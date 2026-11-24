require "test_helper"
require "minitest/mock"

# "Download my data". Every user downloads their own profile and
# the messages they wrote, and nothing anybody else wrote or owns.
class UserDataExportTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("export-owner@example.com", "Olive Owner")
    @organization = create_organization("Export Org")
    @member = create_user("export-member@example.com", "Mia Member")
    @colleague = create_user("export-colleague@example.com", "Carl Colleague")
    @guest = create_user("export-guest@example.com", "Gail Guest")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @general = @organization.channels.find_by!(name: "General")
    [ @member, @colleague ].each { |user| user.ensure_membership_in(@general) }

    @shared = create_channel("client-project")
    [ @user, @member, @guest ].each { |user| user.ensure_membership_in(@shared) }
    @internal = Channel.create!(name: "internal-roadmap", kind: :private_channel, organization: @organization, created_by: @user)
    [ @user, @colleague ].each { |user| user.ensure_membership_in(@internal) }

    @member_dm = Channel.find_or_create_dm([ @member.id, @user.id ], @organization)
    @others_dm = Channel.find_or_create_dm([ @user.id, @colleague.id ], @organization)
  end

  def post_message(user, channel, text, **attributes)
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>", **attributes)
  end

  def export_for(user)
    log_in_as user
    get user_data_export_path
    assert_response :success
    JSON.parse(response.body)
  end

  test "it requires sign-in" do
    get user_data_export_path
    assert_redirected_to new_session_path

    get user_data_export_path, as: :json
    assert_response :unauthorized
  end

  test "it downloads as a JSON attachment" do
    log_in_as @member
    get user_data_export_path

    assert_response :success
    assert_equal "application/json", response.media_type
    assert_match(/\Aattachment;/, response.headers["Content-Disposition"])
    assert_includes response.headers["Content-Disposition"], %(filename="parletto-my-data-#{Date.current.iso8601}.json")
    assert_equal %w[exported_at organizations parletto_version profile], JSON.parse(response.body).keys.sort
  end

  test "the profile holds the member's own settings and keywords" do
    @member.update!(title: "Backend engineer", pronouns: "she/her", time_zone: "Europe/Berlin",
      status_emoji: "🌴", status_text: "On holiday", notification_schedule_days: User::SCHEDULE_WEEKDAYS)
    @member.notification_keywords.create!(keyword: "deploy")
    @member.channel_memberships.find_by!(channel: @shared).update!(notification_level: "mentions")

    data = export_for(@member)

    profile = data["profile"]
    assert_equal "Mia Member", profile["name"]
    assert_equal "export-member@example.com", profile["email"]
    assert_equal "Backend engineer", profile["title"]
    assert_equal "she/her", profile["pronouns"]
    assert_equal "Europe/Berlin", profile["time_zone"]
    assert_equal [ User::SCHEDULE_WEEKDAYS, 0, 1440 ],
      profile.values_at("notification_schedule_days", "notification_schedule_start_minute", "notification_schedule_end_minute")
    assert_equal({ "emoji" => "🌴", "text" => "On holiday", "expires_at" => nil }, profile["status"])
    assert_equal [ "deploy" ], profile["notification_keywords"]

    organization = data["organizations"].sole
    assert_equal [ "Export Org", "member" ], organization.values_at("name", "role")
    shared = organization["channels"].find { |channel| channel["id"] == @shared.id }
    assert_equal [ "client-project", "public_channel", true, "mentions" ], shared.values_at("name", "kind", "member", "notification_level")
  end

  test "it holds only the member's own messages, with channel, thread parent and attachment filenames" do
    root = post_message(@user, @general, "Owner announcement")
    reply = post_message(@member, @general, "Member reply", thread_root: root)
    mine = post_message(@member, @shared, "Member update")
    dm = post_message(@member, @member_dm, "Hi Olive")
    post_message(@user, @member_dm, "Hi Mia, owner here")
    post_message(@member, @shared, "Deleted words").update!(deleted_at: Time.current)
    file = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("report"), filename: "report.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    with_file = post_message(@member, @shared,
      %(See file</div><action-text-attachment sgid="#{file.attachable_sgid}"></action-text-attachment><div>))

    log_in_as @member
    get user_data_export_path
    raw = response.body
    messages = JSON.parse(raw)["organizations"].sole["messages"]

    assert_equal [ reply, mine, dm, with_file ].map(&:id).sort, messages.map { |message| message["id"] }.sort
    by_id = messages.index_by { |message| message["id"] }
    assert_equal [ "General", root.id, "Member reply" ], by_id[reply.id].values_at("channel_name", "thread_parent_id", "body")
    assert_equal "Olive Owner", by_id[dm.id]["channel_name"]
    assert_equal [ "report.pdf" ], by_id[with_file.id]["attachments"]
    assert_equal [], by_id[mine.id]["attachments"]
    refute_includes raw, "Owner announcement"
    refute_includes raw, "owner here"
    refute_includes raw, "Deleted words"
    refute_includes raw, "/rails/active_storage"
  end

  test "another member's DM and private channel are absent, and no one else's email" do
    post_message(@user, @others_dm, "Owner to Carl: salary review")
    post_message(@colleague, @others_dm, "Carl to Owner: thanks")
    post_message(@colleague, @internal, "Roadmap secret")
    post_message(@member, @general, "Hello all")

    log_in_as @member
    get user_data_export_path
    raw = response.body
    channel_ids = JSON.parse(raw)["organizations"].sole["channels"].map { |channel| channel["id"] }

    refute_includes channel_ids, @others_dm.id
    refute_includes channel_ids, @internal.id
    [ "salary review", "Carl to Owner", "Roadmap secret", "internal-roadmap",
      @user.email, @colleague.email, @guest.email ].each { |text| refute_includes raw, text }
  end

  test "messages in a private channel the member has left are left out" do
    @member.ensure_membership_in(@internal)
    post_message(@member, @internal, "Before I left")
    @member.channel_memberships.find_by!(channel: @internal).destroy!

    log_in_as @member
    get user_data_export_path
    refute_includes response.body, "Before I left"
  end

  test "a guest's export holds only their channels and people they share them with" do
    post_message(@guest, @shared, "Guest note")
    post_message(@member, @shared, "Member note in shared")
    post_message(@colleague, @general, "General chatter")
    # Written as a member, before becoming a guest outside General
    post_message(@guest, @general, "Old general post")
    guest_dm = Channel.find_or_create_dm([ @guest.id, @member.id ], @organization)
    post_message(@guest, guest_dm, "Guest to Mia")

    log_in_as @guest
    get user_data_export_path
    raw = response.body
    organization = JSON.parse(raw)["organizations"].sole

    assert_equal "guest", organization["role"]
    assert_equal [ @shared.id, guest_dm.id ].sort, organization["channels"].map { |channel| channel["id"] }.sort
    assert_equal [ "Guest note", "Guest to Mia" ], organization["messages"].map { |message| message["body"] }.sort
    assert_equal "Mia Member", organization["channels"].find { |channel| channel["id"] == guest_dm.id }["name"]
    [ "General", "Old general post", "General chatter", "Member note in shared", "Carl Colleague",
      @member.email, @user.email ].each { |text| refute_includes raw, text }
  end

  test "saved items and reminders point at the message without anyone else's text" do
    theirs = post_message(@user, @shared, "Owner's plan for Q3")
    gone = post_message(@user, @internal, "Private plan")
    SavedMessage.create!(user: @member, message: theirs)
    MessageReminder.create!(user: @member, message: theirs, remind_at: 1.hour.from_now)
    # Saved before the member lost access; no longer readable
    SavedMessage.create!(user: @member, message: gone)
    SavedMessage.create!(user: @colleague, message: post_message(@member, @shared, "Mine, saved by Carl"))

    log_in_as @member
    get user_data_export_path
    raw = response.body
    organization = JSON.parse(raw)["organizations"].sole

    assert_equal [ [ theirs.id, @shared.id, "client-project" ] ],
      organization["saved_messages"].map { |saved| saved.values_at("message_id", "channel_id", "channel_name") }
    reminder = organization["reminders"].sole
    assert_equal [ theirs.id, @shared.id, nil ], reminder.values_at("message_id", "channel_id", "delivered_at")
    assert reminder["remind_at"]
    refute_includes raw, "plan for Q3"
    refute_includes raw, "Private plan"
  end

  test "it covers every organization the user is in, and only those" do
    other = Organization.create!(name: "Second Org")
    @created_objects << other
    OrganizationMembership.create!(user: @member, organization: other, role: "member")
    post_message(@member, other.channels.find_by!(name: "General"), "In the second org")
    outside = Organization.create!(name: "Not Mine")
    @created_objects << outside

    data = export_for(@member)
    assert_equal [ "Export Org", "Second Org" ], data["organizations"].map { |organization| organization["name"] }
    assert_equal [ "In the second org" ], data["organizations"].last["messages"].map { |message| message["body"] }
  end

  test "the JSON is built in chunks, one per message, not as a whole" do
    3.times { |index| post_message(@member, @shared, "Batch #{index}") }

    chunks = UserDataExport.new(user: @member).to_a

    assert_equal 3, chunks.count { |chunk| chunk.start_with?(%({"id":)) && chunk.include?("Batch ") }
    assert_equal 3, JSON.parse(chunks.join)["organizations"].sole["messages"].size
  end

  test "the export is limited to 3 every 10 minutes" do
    log_in_as @member
    memory_store = ActiveSupport::Cache::MemoryStore.new
    UserDataExportsController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      3.times do
        get user_data_export_path
        assert_response :success
      end

      get user_data_export_path
      assert_redirected_to user_settings_about_path
      assert_equal "Too many exports. Try again in a few minutes.", flash[:alert]
    end
  end
end
