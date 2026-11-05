require "test_helper"

# PCORE-297: a bot edits and deletes the messages and thread replies it
# posted, with the rules a person has for their own messages. Anyone else's
# message is a 403, a channel it isn't in a 404.
class BotMessageEditsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-edits-owner@example.com", "Edits Owner")
    @member = create_user("bot-edits-member@example.com", "Edits Member")
    @organization = create_organization("Bot Edits Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("edits-room")
    @other_channel = create_channel("edits-other-room")
    [ @channel, @other_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Edits bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)

    @person_message = @channel.messages.create!(user: @member, content: "<div>Deploying?</div>")
    @bot_message = @channel.messages.create!(user: @bot.user, content: "<div>Shiped</div>")
  end

  def auth(bot = @bot)
    { "Authorization" => "Bearer #{bot.token}" }
  end

  def message_path(message, channel = @channel)
    "/api/v1/channels/#{channel.id}/messages/#{message.id}"
  end

  def edit(message, content, channel = @channel)
    patch message_path(message, channel), params: { message: { content: content } }, headers: auth, as: :json
  end

  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::BaseController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  test "a bot edits its own message: content, edited_at and edit history change, people are told" do
    assert_nil @bot_message.edited_at

    assert_difference -> { @bot_message.message_edits.count }, 1 do
      edit @bot_message, "<div>Shipped</div>"
    end

    assert_response :success
    assert_equal true, response.parsed_body["message"]["edited"]
    assert_equal true, response.parsed_body["message"]["user"]["bot"]
    @bot_message.reload
    assert_equal "Shipped", @bot_message.plain_text
    assert_not_nil @bot_message.edited_at
    assert_equal "Shiped", @bot_message.message_edits.last.content.to_plain_text.strip

    # Members see it edited, with the old version in the history
    log_in_as @member
    get "#{message_path(@bot_message)}/edit_history", as: :json
    assert_response :success
    assert_equal [ "Shiped" ], response.parsed_body["edits"].map { |e| Nokogiri::HTML(e["content"]).text.strip }
  end

  test "a bot's edit is broadcast to the people in the channel" do
    delivered = []
    NotificationBroadcaster.stub(:deliver, ->(user:, payload:) { delivered << [ user.id, payload ] }) do
      edit @bot_message, "<div>Shipped</div>"
    end

    assert_response :success
    edits = delivered.select { |_, payload| payload[:type] == "message_edit" && payload[:message_id] == @bot_message.id }
    assert_includes edits.map(&:first), @member.id
  end

  test "a bot edits its own thread reply" do
    reply = @channel.messages.create!(user: @bot.user, thread_root: @person_message, content: "<div>On it</div>")

    edit reply, "<div>Done</div>"

    assert_response :success
    assert_equal @person_message.id, response.parsed_body["message"]["thread_root_id"]
    assert_equal "Done", reply.reload.plain_text
    assert_not_nil reply.edited_at
  end

  test "a bot's edit follows the 4,000-character limit" do
    edit @bot_message, "<div>#{'a' * 4000}</div>"
    assert_response :success

    edit @bot_message, "<div>#{'a' * 4001}</div>"
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Content is too long (maximum is 4000 characters)"
    assert_equal "a" * 4000, @bot_message.reload.plain_text
  end

  test "a bot can't edit a person's message or another bot's" do
    other = Bot.build_for(organization: @organization, created_by: @user, name: "Other bot")
    other.save!
    other.user.ensure_membership_in(@channel)
    other_message = @channel.messages.create!(user: other.user, content: "<div>Theirs</div>")

    [ @person_message, other_message ].each do |message|
      edit message, "<div>Hijacked</div>"
      assert_response :forbidden
      assert_equal [ "You can only edit your own messages." ], response.parsed_body["errors"]
      assert_nil message.reload.edited_at
    end
    assert_equal "Deploying?", @person_message.plain_text
  end

  test "a bot deletes its own message: soft-deleted, gone from the timeline and from another bot's events" do
    other = Bot.build_for(organization: @organization, created_by: @user, name: "Listening bot")
    other.save!
    other.user.ensure_membership_in(@channel)

    delivered = []
    NotificationBroadcaster.stub(:deliver, ->(user:, payload:) { delivered << [ user.id, payload ] }) do
      assert_no_difference "Message.count" do
        delete message_path(@bot_message), headers: auth, as: :json
      end
    end

    assert_response :success
    assert_equal true, response.parsed_body["message"]["deleted"]
    assert @bot_message.reload.deleted?
    assert_includes delivered.select { |_, payload| payload[:type] == "message_delete" }.map(&:first), @member.id
    # Deleting your own message is not moderation
    assert_not AuditEvent.exists?(action: "message_deleted_by_owner")

    get "/api/v1/bot/events", params: { after_id: 0 }, headers: auth(other), as: :json
    assert_response :success
    assert_equal [ @person_message.id ], response.parsed_body["events"].map { |e| e["id"] }

    get "/api/v1/channels/#{@channel.id}/messages", headers: auth, as: :json
    deleted = response.parsed_body["messages"].find { |m| m["id"] == @bot_message.id }
    assert_equal true, deleted["deleted"]
    assert_equal "", deleted["content"]

    # A deleted message can't be edited any more
    edit @bot_message, "<div>Back</div>"
    assert_response :not_found
  end

  test "a bot deletes its own thread reply" do
    reply = @channel.messages.create!(user: @bot.user, thread_root: @person_message, content: "<div>On it</div>")

    delete message_path(reply), headers: auth, as: :json

    assert_response :success
    assert reply.reload.deleted?
  end

  test "a bot can't delete a person's message: it is never an owner" do
    assert_not @bot.user.owner_of?(@organization)

    delete message_path(@person_message), headers: auth, as: :json

    assert_response :forbidden
    assert_equal [ "You can only delete your own messages." ], response.parsed_body["errors"]
    assert_not @person_message.reload.deleted?
  end

  test "a message in a channel the bot isn't in is a 404, even its own from before" do
    old_message = @other_channel.messages.create!(user: @bot.user, content: "<div>Before I left</div>")
    person_message = @other_channel.messages.create!(user: @member, content: "<div>Hello</div>")

    [ old_message, person_message ].each do |message|
      edit message, "<div>Changed</div>", @other_channel
      assert_response :not_found

      delete message_path(message, @other_channel), headers: auth, as: :json
      assert_response :not_found
    end
    assert_not old_message.reload.deleted?
    assert_nil old_message.edited_at

    # A message from another channel through one the bot is in is a 404 too
    edit old_message, "<div>Changed</div>"
    assert_response :not_found
  end

  test "edits and deletes count against the bot's 30 writes a minute" do
    messages = Array.new(15) { |i| @channel.messages.create!(user: @bot.user, content: "<div>Note #{i}</div>") }

    with_rate_limit_store do
      messages.each { |message| edit message, "<div>Updated</div>" }
      assert_response :success
      messages.first(14).each { |message| delete message_path(message), headers: auth, as: :json }
      assert_response :success

      post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json
      assert_response :success

      delete message_path(messages.last), headers: auth, as: :json
      assert_response :too_many_requests
      assert_not messages.last.reload.deleted?

      edit messages.last, "<div>Again</div>"
      assert_response :too_many_requests

      # Reads aren't held back
      get "/api/v1/channels/#{@channel.id}/messages", headers: auth, as: :json
      assert_response :success
    end
  end

  # PCORE-358: what an edited instruction said before, as a person sees it
  test "a bot reads the edit history of a person's message, as the person does" do
    log_in_as @member
    patch message_path(@person_message), params: { message: { content: "<div>Deploying today?</div>" } }, as: :json
    assert_response :success
    patch message_path(@person_message), params: { message: { content: "<div>Deploying tomorrow?</div>" } }, as: :json
    assert_response :success
    get "#{message_path(@person_message)}/edit_history", as: :json
    assert_response :success
    person_body = response.parsed_body

    get "#{message_path(@person_message)}/edit_history", headers: auth, as: :json

    assert_response :success
    assert_equal person_body, response.parsed_body
    assert_equal "Deploying tomorrow?", Nokogiri::HTML(response.parsed_body["current_version"]["content"]).text.strip
    assert_equal [ "Deploying today?", "Deploying?" ],
      response.parsed_body["edits"].map { |e| Nokogiri::HTML(e["content"]).text.strip }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot's edit history read is a 404 for a channel it isn't in or a deleted message" do
    other_message = @other_channel.messages.create!(user: @member, content: "<div>Elsewhere</div>")
    other_message.update!(content: "<div>Elsewhere, edited</div>")

    get "#{message_path(other_message, @other_channel)}/edit_history", headers: auth, as: :json
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    # Nor through a channel the bot is in
    get "#{message_path(other_message)}/edit_history", headers: auth, as: :json
    assert_response :not_found

    # A deleted message is gone for the bot, even its own
    edit @bot_message, "<div>Shipped</div>"
    assert_response :success
    [ @person_message, @bot_message ].each { |message| message.update!(deleted_at: Time.current) }
    [ @person_message, @bot_message ].each do |message|
      get "#{message_path(message)}/edit_history", headers: auth, as: :json
      assert_response :not_found
      assert_equal [ "Resource not found" ], response.parsed_body["errors"]
    end
  end
end
