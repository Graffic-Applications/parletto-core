require "test_helper"

# With a bot token, a bot blocks people and reports messages and people as a
# member does. Its blocks are its own; listing, resolving and deleting
# through reports stay owner-only, so they are a 403 for a bot.
class BotBlocksAndReportsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-reports-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Reports Org")
    @pest = create_user("bot-reports-pest@example.com", "Pat Pest")
    OrganizationMembership.create!(user: @pest, organization: @organization, role: "member")
    @channel = create_channel("bot-reports-room")
    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Mod bot")
    @bot.save!
    [ @user, @pest, @bot.user ].each { |user| user.ensure_membership_in(@channel) }
    @message = Message.create!(user: @pest, channel: @channel, content: "<div>Spam spam</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  test "a bot blocks, lists and unblocks someone" do
    post "/api/v1/blocks", params: { user_id: @pest.id }, headers: auth, as: :json
    assert_response :success
    assert_equal [ @bot.user, @pest ], [ UserBlock.sole.blocker, UserBlock.sole.blocked ]

    get "/api/v1/blocks", headers: auth, as: :json
    assert_equal [ @pest.id ], response.parsed_body["user_ids"]

    delete "/api/v1/blocks/#{@pest.id}", headers: auth, as: :json
    assert_response :success
    assert_equal 0, UserBlock.count
  end

  test "a bot reports a message in its channel and a person" do
    post "/api/v1/reports", params: { message_id: @message.id, reason: "Spam" }, headers: auth, as: :json
    assert_response :created
    post "/api/v1/reports", params: { user_id: @pest.id }, headers: auth, as: :json
    assert_response :created

    assert_equal [ @bot.user ], ContentReport.distinct.pluck(:reporter_id).map { |id| User.find(id) }
    assert_equal [ @message.id, nil ], ContentReport.order(:id).pluck(:message_id)
  end

  test "a bot can't list, resolve or delete through reports" do
    report = ContentReport.create!(organization: @organization, reporter: @user, reported_user: @pest, message: @message)

    get "/api/v1/reports", headers: auth, as: :json
    assert_response :forbidden
    patch "/api/v1/reports/#{report.id}", params: { status: "resolved" }, headers: auth, as: :json
    assert_response :forbidden
    delete "/api/v1/reports/#{report.id}/message", headers: auth, as: :json
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)
  end
end
