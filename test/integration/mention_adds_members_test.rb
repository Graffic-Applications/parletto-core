require "test_helper"

# An @mention of someone of the organization, person or bot, who
# isn't in the channel adds them, if the sender may add members there. The
# composer offers them, marked addable, to that sender only.
class MentionAddsMembersTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("mention-add-owner@example.com", "Olive Owner")
    @organization = create_organization("Mention Add Org")
    @member = create_user("mention-add-member@example.com", "Mia Member")
    @outsider = create_user("mention-add-outsider@example.com", "Otto Outsider")
    @guest = create_user("mention-add-guest@example.com", "Gail Guest")
    [ @member, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")

    @channel = create_channel("lobby")
    [ @user, @member, @guest ].each { |user| user.ensure_membership_in(@channel) }
    @private = Channel.create!(name: "finance", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << @private
    [ @user, @member ].each { |user| user.ensure_membership_in(@private) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    @bot.save!
  end

  def mention(*names)
    "<div>#{names.map { |name| "<span class=\"mention\">@#{name}</span>" }.join(" ")} please look</div>"
  end

  def post_mention(channel, *names)
    post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: mention(*names) } }, as: :json
    assert_response :success
    Message.find(response.parsed_body["message"]["id"])
  end

  def member?(channel, user)
    channel.channel_memberships.exists?(user: user)
  end

  # The channels the "new_channel" events to +user+ name
  def new_channel_ids(user)
    broadcasts(NotificationsChannel.broadcasting_for(user)).map { |data| JSON.parse(data) }
      .select { |data| data["type"] == "new_channel" }.map { |data| data["channel_id"] }
  end

  def added_events(channel)
    AuditEvent.where(action: "channel_member_added", target: channel)
  end

  # --- Public channels -----------------------------------------------------------

  test "a member mentioning a person and a bot outside a public channel adds both and tells the person" do
    log_in_as @member
    message = post_mention(@channel, "Otto Outsider", "Ledger bot")
    assert_equal [ @channel.id ], new_channel_ids(@outsider)

    assert member?(@channel, @outsider)
    assert member?(@channel, @bot.user)
    assert_equal [ @outsider.id, @bot.user_id ].sort, message.mentions.pluck(:user_id).sort
    # Like a bot already in the channel, it follows no thread
    assert ThreadParticipation.exists?(user: @outsider, root_message: message)
    assert_not ThreadParticipation.exists?(user: @bot.user)
    # A public channel logs nothing
    assert_empty added_events(@channel)

    # The bot gets the mention in its event feed
    get "/api/v1/bot/events", params: { after_id: message.id - 1 }, headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
    assert_response :success
    event = response.parsed_body["events"].sole
    assert_equal message.id, event["id"]
    assert event["mentions_bot"]
  end

  test "someone already in the channel is mentioned without a second membership or a broadcast" do
    @bot.user.ensure_membership_in(@private)
    log_in_as @user
    message = nil
    assert_no_difference -> { ChannelMembership.count } do
      message = post_mention(@private, "Mia Member", "Ledger bot")
    end
    assert_empty new_channel_ids(@member)
    assert_equal [ @member.id, @bot.user_id ].sort, message.mentions.pluck(:user_id).sort
    assert_empty added_events(@private)
  end

  test "a revoked bot or one of another organization is never added" do
    other = Bot.build_for(organization: Organization.create!(name: "Other Mention Org"), created_by: @user, name: "Stranger bot")
    other.save!
    @created_objects << other.organization
    @bot.revoke!

    log_in_as @member
    message = post_mention(@channel, "Ledger bot", "Stranger bot")
    assert_empty message.mentions
    assert_not member?(@channel, @bot.user)
    assert_not member?(@channel, other.user)
  end

  # --- Guests --------------------------------------------------------------------

  test "a guest outside the channel is not pulled in, and a guest's mention adds nobody" do
    log_in_as @user
    assert_empty post_mention(@private, "Gail Guest").mentions
    assert_not member?(@private, @guest)

    log_in_as @guest
    message = post_mention(@channel, "Otto Outsider", "Ledger bot", "Mia Member")
    assert_equal [ @member.id ], message.mentions.pluck(:user_id)
    assert_not member?(@channel, @outsider)
    assert_not member?(@channel, @bot.user)
  end

  # --- Private channels ----------------------------------------------------------

  test "in a private channel a plain member's mention adds nobody, and doesn't notify them" do
    log_in_as @member
    assert_no_difference -> { ChannelMembership.count } do
      message = post_mention(@private, "Otto Outsider", "Ledger bot")
      assert_empty message.mentions
    end
    assert_empty added_events(@private)
  end

  test "the private channel's creator adds a person and a bot, each logged as added by them" do
    log_in_as @user
    assert_difference -> { added_events(@private).where(actor: @user).count }, 2 do
      post_mention(@private, "Otto Outsider", "Ledger bot")
    end
    assert member?(@private, @outsider)
    assert member?(@private, @bot.user)
    assert_equal [ "Ledger bot", "Otto Outsider" ], added_events(@private).map { |event| event.metadata["user_name"] }.sort
  end

  # --- DMs -----------------------------------------------------------------------

  test "a mention in a DM adds nobody to it" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    @created_objects << dm
    log_in_as @user
    assert_no_difference -> { dm.channel_memberships.count } do
      message = post_mention(dm, "Otto Outsider", "Ledger bot", "Mia Member")
      assert_equal [ @member.id ], message.mentions.pluck(:user_id)
    end
  end

  # --- Bots as senders -----------------------------------------------------------

  test "a bot's mention adds nobody" do
    @bot.user.ensure_membership_in(@channel)
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: mention("Otto Outsider") } },
      headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
    assert_response :success
    assert_not member?(@channel, @outsider)
  end

  # --- The composer's suggestions ------------------------------------------------

  def addable_names(channel)
    get "/api/v1/channels/#{channel.id}/members", params: { include_addable: "true" }, as: :json
    assert_response :success
    response.parsed_body.select { |member| member["addable"] }.map { |member| member["name"] }
  end

  test "include_addable lists the people and active bots outside the channel to whoever may add them" do
    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/members", params: { include_addable: "true" }, as: :json
    assert_response :success
    body = response.parsed_body
    # Members first, then whom a mention adds; never the outside guest of the private channel
    assert_equal [ "Gail Guest", "Olive Owner", "Ledger bot", "Otto Outsider" ], body.map { |member| member["name"] }
    bot = body.find { |member| member["name"] == "Ledger bot" }
    assert_equal({ "id" => @bot.user_id, "name" => "Ledger bot", "display_name" => nil, "bot" => true, "photo_url" => nil, "guest" => false, "addable" => true }, bot)
    assert_not body.find { |member| member["name"] == "Olive Owner" }.key?("addable")

    # Without the param, the members only
    get "/api/v1/channels/#{@channel.id}/members", as: :json
    assert_equal [ "Gail Guest", "Olive Owner" ], response.parsed_body.map { |member| member["name"] }

    # Owners see people's emails, never the bot's placeholder
    log_in_as @user
    get "/api/v1/channels/#{@private.id}/members", params: { include_addable: "true" }, as: :json
    body = response.parsed_body
    assert_equal [ "Ledger bot", "Otto Outsider" ], body.select { |member| member["addable"] }.map { |member| member["name"] }
    assert_equal "mention-add-outsider@example.com", body.find { |member| member["name"] == "Otto Outsider" }["email"]
    assert_not body.find { |member| member["name"] == "Ledger bot" }.key?("email")

    @bot.revoke!
    assert_equal [ "Otto Outsider" ], addable_names(@private)
  end

  test "include_addable adds nobody for a plain member of a private channel, a guest or a DM" do
    log_in_as @member
    assert_empty addable_names(@private)

    log_in_as @guest
    assert_empty addable_names(@channel)

    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    @created_objects << dm
    log_in_as @user
    assert_empty addable_names(dm)
  end
end
