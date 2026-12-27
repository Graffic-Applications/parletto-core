require "test_helper"

# With a bot token, the Saved endpoints people use work for
# messages in channels and DMs the bot is in, as for a member, so an agent
# keeps a to-do list of instructions. Saves are private to the bot; saving
# and unsaving are writes, and saving twice is a 200 no-op.
class BotSavedMessagesTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-saved-owner@example.com", "Saved Owner")
    @organization = create_organization("Bot Saved Org")
    @channel = create_channel("bot-saved-room")
    @other_channel = create_channel("bot-saved-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "To-do bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @bot.user.ensure_membership_in(@other_channel)

    @message = Message.create!(user: @user, channel: @channel, content: "<div>Deploy on Friday</div>")
  end

  def auth(token = @token)
    { "Authorization" => "Bearer #{token}" }
  end

  def save(message, headers: auth)
    post "/api/v1/messages/#{message.id}/save", headers: headers, as: :json
  end

  def unsave(message)
    delete "/api/v1/messages/#{message.id}/save", headers: auth, as: :json
  end

  def listed_message_ids
    get "/api/v1/saved_messages", headers: auth, as: :json
    assert_response :success
    response.parsed_body["saved_messages"].map { |entry| entry["message_id"] }
  end

  test "a bot saves a message, lists it and unsaves it, as a member does" do
    save(@message)

    assert_response :success
    assert_equal [ @bot.user, @message ], [ SavedMessage.sole.user, SavedMessage.sole.message ]
    body = response.parsed_body["saved_message"]
    assert_equal @message.id, body["message_id"]
    assert_equal "Deploy on Friday", body.dig("message", "excerpt")
    assert_equal({ "id" => @user.id, "name" => "Saved Owner" }, body.dig("message", "user"))
    assert_equal({ "id" => @channel.id, "name" => "bot-saved-room", "kind" => "public_channel" }, body["channel"])
    assert_equal "30", response.headers["X-RateLimit-Limit"]

    get "/api/v1/saved_messages", headers: auth, as: :json
    assert_response :success
    assert_equal [ body ], response.parsed_body["saved_messages"]
    assert_equal [ @message.id ], response.parsed_body["message_ids"]
    assert_equal "300", response.headers["X-RateLimit-Limit"]

    unsave(@message)
    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_equal "30", response.headers["X-RateLimit-Limit"]
    assert_empty listed_message_ids
  end

  test "saving twice is idempotent and unsaving an unsaved message is a 200" do
    save(@message)
    first = response.parsed_body["saved_message"]
    save(@message)

    assert_response :success
    assert_equal first, response.parsed_body["saved_message"]
    assert_equal 1, SavedMessage.where(user: @bot.user).count

    unsave(@message)
    unsave(@message)
    assert_response :success
  end

  test "a retry with an Idempotency-Key is replayed" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Rails.stub(:cache, memory_store) do
      save(@message, headers: auth.merge("Idempotency-Key" => "save-1"))
      assert_response :success
      save(@message, headers: auth.merge("Idempotency-Key" => "save-1"))
      assert_response :success
      assert_equal "true", response.headers["Idempotent-Replayed"]
    end
  end

  test "saves are private to the bot" do
    SavedMessage.create!(user: @user, message: @message)
    save(@message)

    assert_equal [ @message.id ], listed_message_ids
    unsave(@message)
    assert_equal [ @user ], SavedMessage.where(message: @message).map(&:user)

    log_in_as @user
    get "/api/v1/saved_messages", as: :json
    assert_equal [ @message.id ], response.parsed_body["message_ids"]
  end

  test "a message in a DM with the bot is saved, named after the person" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    in_dm = Message.create!(user: @user, channel: dm, content: "<div>Remind me tomorrow</div>")

    save(in_dm)

    assert_response :success
    assert_equal({ "id" => dm.id, "name" => "Saved Owner", "kind" => "direct_message" },
      response.parsed_body.dig("saved_message", "channel"))
  end

  test "a message in a channel the bot isn't in is a 404" do
    outside = create_channel("bot-saved-outside")
    @user.ensure_membership_in(outside)
    secret = Message.create!(user: @user, channel: outside, content: "<div>Not for bots</div>")

    save(secret)
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    unsave(secret)
    assert_response :not_found
    assert_not SavedMessage.exists?(user: @bot.user)
  end

  test "another organization's message is a 404 and never listed" do
    other_owner = create_user("bot-saved-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Saved Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    theirs = Message.create!(user: other_owner, channel: foreign, content: "<div>Theirs</div>")

    save(theirs)
    assert_response :not_found

    SavedMessage.create!(user: @bot.user, message: theirs)
    save(@message)
    assert_equal [ @message.id ], listed_message_ids
    assert_equal [ @message.id ], response.parsed_body["message_ids"]
  end

  test "a channel the bot left drops out of the list" do
    stays = @message
    goes = Message.create!(user: @user, channel: @other_channel, content: "<div>Goes</div>")
    save(stays)
    save(goes)
    assert_equal [ goes.id, stays.id ], listed_message_ids

    delete "/api/v1/channels/#{@other_channel.id}/leave", headers: auth, as: :json
    assert_response :success

    assert_equal [ stays.id ], listed_message_ids
    assert_equal [ stays.id ], response.parsed_body["message_ids"]
  end

  test "a bot checks off a save as completed, as a write, and moves it back" do
    save(@message)

    patch "/api/v1/messages/#{@message.id}/save", params: { completed: true }, headers: auth, as: :json

    assert_response :success
    assert_not_nil response.parsed_body.dig("saved_message", "completed_at")
    assert_equal "30", response.headers["X-RateLimit-Limit"]
    get "/api/v1/saved_messages", params: { status: "in_progress" }, headers: auth, as: :json
    assert_empty response.parsed_body["saved_messages"]
    assert_equal [ @message.id ], response.parsed_body["completed_message_ids"]

    patch "/api/v1/messages/#{@message.id}/save", params: { completed: false }, headers: auth, as: :json

    assert_response :success
    assert_nil SavedMessage.sole.completed_at
  end
end
