require "test_helper"

# The DM list carries each DM's last message for the phone's DMs tab, and a
# new message's live event carries the same, as Slack mobile's DMs (PCORE-880)
class DmLastMessagePreviewApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("preview-me@example.com", "Preview Me")
    @other = create_user("preview-other@example.com", "Preview Other")
    @organization = create_organization("Preview Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    log_in_as @user
  end

  def last_messages
    get "/api/v1/channels/direct_messages", as: :json
    assert_response :success
    response.parsed_body["channels"].to_h { |c| [ c["id"], c["last_message"] ] }
  end

  def say(user, content, **attributes)
    Message.create!(user: user, channel: @dm, content: content, **attributes)
  end

  def file_html(filename, content_type = "image/png")
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("bytes"), filename: filename, content_type: content_type,
      key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    %(<action-text-attachment sgid="#{blob.attachable_sgid}" content-type="#{content_type}" filename="#{filename}"></action-text-attachment>)
  end

  def deliveries_to(recipient)
    payloads = []
    recorder = ->(user:, payload:) { payloads << payload if user == recipient }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    payloads
  end

  test "a DM's last message: who wrote it, its plain text, kind and time; null before the first" do
    assert_nil last_messages.fetch(@dm.id)

    posted_at = Time.zone.parse("2026-12-29 10:15:00")
    say(@other, "<div>Older</div>")
    mention = %(<action-text-attachment content-type="text/x-mention" content="@Preview Me"></action-text-attachment>)
    message = travel_to(posted_at) { say(@other, "<div>See you at <strong>3</strong>, #{mention}</div>") }

    assert_equal(
      { "id" => message.id, "user_id" => @other.id, "preview" => "See you at 3, @Preview Me",
        "created_at" => posted_at.iso8601, "kind" => "text" },
      last_messages[@dm.id]
    )
  end

  test "attachment-only messages say what they are; text wins over the kind; long text is cut at 120" do
    say(@user, "<div>#{file_html('a.png')}</div>")
    assert_equal [ "", "photo", @user.id ], last_messages[@dm.id].values_at("preview", "kind", "user_id")

    say(@user, "<div>#{file_html('clip.webm', 'audio/webm')}</div>")
    assert_equal [ "", "voice_clip" ], last_messages[@dm.id].values_at("preview", "kind")

    say(@user, "<div>#{file_html('r.pdf', 'application/pdf')}#{file_html('b.png')}</div>")
    assert_equal [ "", "file" ], last_messages[@dm.id].values_at("preview", "kind")

    say(@user, "<div>Look #{file_html('c.png')}</div>")
    assert_equal [ "Look", "photo" ], last_messages[@dm.id].values_at("preview", "kind")

    poll = Message.new(user: @other, channel: @dm, content: "<div>📊 Poll: Lunch?</div>")
    poll.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi])
    poll.save!
    assert_equal [ "Lunch?", "poll" ], last_messages[@dm.id].values_at("preview", "kind")

    say(@other, "<div>#{'word ' * 40}</div>")
    preview = last_messages[@dm.id]["preview"]
    assert_equal 120, preview.length
    assert preview.end_with?("...")
  end

  test "deleted messages, system lines and thread-only replies are passed over" do
    kept = say(@other, "<div>Kept</div>")
    say(@other, "<div>In the thread</div>", thread_root_id: kept.id)
    say(@user, "<div>Gone</div>").update!(deleted_at: Time.current)

    assert_equal [ kept.id, "Kept" ], last_messages[@dm.id].values_at("id", "preview")
  end

  test "the list reads every DM's last message in the same number of queries" do
    count_for = lambda do
      count = 0
      counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
      ActiveSupport::Notifications.subscribed(counter, "sql.active_record") do
        get "/api/v1/channels/direct_messages", as: :json
      end
      assert_response :success
      count
    end

    say(@other, "<div>#{file_html('one.png')}</div>")
    one = count_for.call

    3.times do |i|
      person = create_user("preview-more-#{i}@example.com", "More #{i}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      dm = Channel.find_or_create_dm([ @user.id, person.id ], @organization)
      poll = Message.new(user: person, channel: dm, content: "<div>Poll #{i}</div>")
      poll.poll = Poll.build_from(question: "Q#{i}?", option_texts: %w[A B])
      poll.save!
      Message.create!(user: person, channel: dm, content: "<div>Hi #{i} #{file_html("#{i}.png")}</div>")
    end

    # Each DM adds its other member and their users only through the
    # existing preloads; the last messages are a fixed four queries
    assert_equal one, count_for.call
    assert_equal 4, response.parsed_body["channels"].count { |c| c["last_message"] }
  end

  test "a new DM message's live event carries its last message, a channel's doesn't" do
    message = nil
    payloads = deliveries_to(@user) do
      message = say(@other, "<div>Live one</div>")
      MessageNotificationService.new(message: message, organization: @organization).broadcast
    end
    event = payloads.find { |p| p[:type] == "new_message" }
    assert_equal [ message.id, @other.id, "Live one", "text" ],
      event[:last_message].values_at(:id, :user_id, :preview, :kind)

    channel = create_channel("preview-channel")
    ChannelMembership.create!(user: @user, channel: channel)
    ChannelMembership.create!(user: @other, channel: channel)
    payloads = deliveries_to(@user) do
      in_channel = Message.create!(user: @other, channel: channel, content: "<div>Not a DM</div>")
      MessageNotificationService.new(message: in_channel, organization: @organization).broadcast
    end
    refute payloads.find { |p| p[:type] == "new_message" }.key?(:last_message)
  end
end
