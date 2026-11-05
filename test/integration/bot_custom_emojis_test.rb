require "test_helper"

# PCORE-361: with a bot token, GET /api/v1/custom_emojis lists the bot's
# organization's custom emoji, as for any member, so an agent can react with
# :name:. Adding and deleting them stay owner-only, a 403 for a bot.
class BotCustomEmojisTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-emoji-owner@example.com", "Emoji Owner")
    @organization = create_organization("Bot Emoji Org")
    @channel = create_channel("bot-emoji-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ship bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @shipit = @organization.custom_emojis.create!(name: "shipit", created_by: @user)
    @organization.custom_emojis.create!(name: "party-parrot", created_by: @user)

    @other_organization = Organization.create!(name: "Other Bot Emoji Org")
    @created_objects << @other_organization
    @other_owner = create_user("bot-emoji-other@example.com", "Other Owner")
    OrganizationMembership.create!(user: @other_owner, organization: @other_organization, role: "owner")
    @other_organization.custom_emojis.create!(name: "elsewhere", created_by: @other_owner)

    @message = Message.create!(user: @user, channel: @channel, content: "<div>Deployed</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  test "a bot lists only its organization's custom emoji" do
    get "/api/v1/custom_emojis", headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert body["success"]
    assert_equal %w[party-parrot shipit], body["custom_emojis"].map { |emoji| emoji["name"] }
    shipit = body["custom_emojis"].find { |emoji| emoji["name"] == "shipit" }
    assert_equal @shipit.id, shipit["id"]
    assert shipit.key?("url")
    assert_equal({ "id" => @user.id, "name" => "Emoji Owner" }, shipit["created_by"])
    assert response.headers["X-RateLimit-Limit"].present?
  end

  test "a bot can't add or delete custom emoji" do
    assert_no_difference "CustomEmoji.count" do
      post "/api/v1/custom_emojis", params: { name: "botmoji" }, headers: auth, as: :json
    end
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)

    assert_no_difference "CustomEmoji.count" do
      delete "/api/v1/custom_emojis/#{@shipit.id}", headers: auth, as: :json
    end
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)
  end

  test "a bot reacts with a custom emoji from the list" do
    get "/api/v1/custom_emojis", headers: auth, as: :json
    name = response.parsed_body["custom_emojis"].find { |emoji| emoji["name"] == "shipit" }["name"]

    assert_difference "Reaction.count", 1 do
      post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions",
        params: { emoji: ":#{name}:", action: "add" }, headers: auth, as: :json
    end
    assert_response :success
    assert_equal "added", response.parsed_body["action"]
    assert_equal ":shipit:", @message.reactions.find_by!(user: @bot.user).emoji
  end

  test "a bot can't react with another organization's custom emoji" do
    assert_no_difference "Reaction.count" do
      post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions",
        params: { emoji: ":elsewhere:", action: "add" }, headers: auth, as: :json
    end
    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Unknown emoji" ] }, response.parsed_body)
  end
end
