require "test_helper"

# PCORE-337: POST …/messages/:id/reactions takes an optional "action", "add"
# or "remove", so a bot retrying after a timeout doesn't undo its own
# reaction. Without it the call still toggles.
class BotReactionActionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-react-action-owner@example.com", "Reaction Owner")
    @member = create_user("bot-react-action-member@example.com", "Reaction Member")
    @organization = create_organization("Bot Reaction Action Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("reaction-action-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Reaction bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @message = Message.create!(user: @member, channel: @channel, content: "<div>Please deploy</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def react(params)
    post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", params: params, headers: auth, as: :json
  end

  # The reaction_update broadcasts sent in the block
  def reaction_updates
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << payload if payload[:type] == "reaction_update" }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def bot_reactions
    @message.reactions.where(user: @bot.user, emoji: "👀")
  end

  def reaction_emojis
    response.parsed_body.dig("message", "reactions").map { |reaction| reaction["emoji"] }
  end

  test "add twice leaves one reaction and broadcasts once" do
    updates = reaction_updates do
      react(emoji: "👀", action: "add")
      assert_response :success
      assert_equal "added", response.parsed_body["action"]

      react(emoji: "👀", action: "add")
      assert_response :success
      assert_equal true, response.parsed_body["success"]
      assert_equal "added", response.parsed_body["action"]
      assert_equal [ "👀" ], reaction_emojis
    end

    assert_equal 1, bot_reactions.count
    # One round of updates, for the first call only
    assert_equal @channel.broadcast_recipients.count, updates.size
    assert_not_empty updates
  end

  test "remove twice removes it once and broadcasts once" do
    bot_reactions.create!

    updates = reaction_updates do
      2.times do
        react(emoji: "👀", action: "remove")
        assert_response :success
        assert_equal "removed", response.parsed_body["action"]
        assert_empty reaction_emojis
      end
    end

    assert_not bot_reactions.exists?
    assert_equal @channel.broadcast_recipients.count, updates.size
    assert_not_empty updates
  end

  test "remove of a missing reaction is a 200 with no broadcast and leaves others alone" do
    @message.reactions.create!(user: @member, emoji: "👀")

    updates = reaction_updates do
      react(emoji: "👀", action: "remove")
    end

    assert_response :success
    assert_equal "removed", response.parsed_body["action"]
    assert_equal [ "👀" ], reaction_emojis
    assert @message.reactions.exists?(user: @member, emoji: "👀")
    assert_empty updates
  end

  test "any other action is a 422 in the bot error shape and changes nothing" do
    [ "toggle", "", "ADD", 1, [ "add" ], { "add" => true } ].each do |action|
      updates = reaction_updates { react(emoji: "👀", action: action) }

      assert_response :unprocessable_entity, "action #{action.inspect}"
      assert_equal({ "success" => false, "errors" => [ "Action must be \"add\" or \"remove\"" ] }, response.parsed_body)
      assert_empty updates
    end
    assert_not bot_reactions.exists?
  end

  test "no action still toggles" do
    react(emoji: "👀")
    assert_equal "added", response.parsed_body["action"]
    assert_equal 1, bot_reactions.count

    react(emoji: "👀")
    assert_equal "removed", response.parsed_body["action"]
    assert_not bot_reactions.exists?
  end

  test "add still refuses an unknown custom emoji" do
    react(emoji: ":nope:", action: "add")

    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Unknown emoji" ] }, response.parsed_body)
  end

  test "a person can send an action with a session too" do
    log_in_as @member
    2.times do
      post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", params: { emoji: "👀", action: "add" }, as: :json
      assert_response :success
    end

    assert_equal 1, @message.reactions.where(user: @member, emoji: "👀").count
  end
end
