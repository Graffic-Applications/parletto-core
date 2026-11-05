require "test_helper"

# PCORE-382: mentions bypass mute, so a message that @mentions someone who
# muted the channel, or the thread for a reply, still bumps their badge.
# Mentions are parsed after the message is saved, after UnreadTracker's
# callbacks, so this goes through the API rather than a Mention made by hand.
# A muted channel stays off All unreads: its badge shows nowhere.
class MutedMentionsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("muted-mentions-me@example.com", "Muted Me")
    @other = create_user("muted-mentions-other@example.com", "Muted Other")
    @bystander = create_user("muted-mentions-bystander@example.com", "Muted Bystander")
    @organization = create_organization("Muted Mentions Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @bystander, organization: @organization, role: "member")
    @channel = create_channel("muted-mentions-room")
    [ @user, @other, @bystander ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    membership(@user).update!(muted: true)
    log_in_as @other
  end

  def membership(user)
    ChannelMembership.find_by!(user: user, channel: @channel)
  end

  def mention(name)
    "<div><span class=\"mention\">@#{name}</span> have a look</div>"
  end

  def post_message(content)
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: content } }, as: :json
    assert_response :success
    Message.order(:id).last
  end

  def reply(root, content, also_in_channel: false)
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: content, also_in_channel: also_in_channel } }, as: :json
    assert_response :success
    Message.order(:id).last
  end

  def participation(user, root)
    ThreadParticipation.find_by!(user: user, root_message: root)
  end

  test "a message mentioning a member who muted the channel bumps their badge once" do
    message = post_message(mention("Muted Me"))

    assert_equal [ @user.id ], message.mentions.pluck(:user_id)
    assert_equal 1, membership(@user).unread_count
    assert_equal 1, membership(@bystander).unread_count
    assert_equal 0, membership(@other).unread_count
  end

  test "a mention of an unmuted member counts once, and a plain message skips the muted member" do
    post_message(mention("Muted Bystander"))
    post_message("<div>Plain chatter</div>")

    assert_equal 2, membership(@bystander).unread_count
    assert_equal 0, membership(@user).unread_count
  end

  test "a muted channel with a mention stays off All unreads, and shows its count once unmuted" do
    post_message(mention("Muted Me"))
    log_in_as @user

    get "/api/v1/unreads", as: :json
    assert_response :success
    assert_not_includes response.parsed_body["groups"].map { |group| group["id"] }, @channel.id

    patch "/api/v1/channels/#{@channel.id}/toggle_mute", as: :json
    assert_response :success
    get "/api/v1/unreads", as: :json
    group = response.parsed_body["groups"].find { |g| g["id"] == @channel.id }
    assert_equal 1, group["unread_count"]
  end

  test "a reply also sent to the channel mentioning a member who muted the channel bumps their badge" do
    root = post_message("<div>Root</div>")
    membership(@user).update!(unread_count: 0)

    reply(root, mention("Muted Me"), also_in_channel: true)

    assert_equal 1, membership(@user).unread_count
  end

  test "a reply mentioning a participant who muted the thread bumps their thread badge once" do
    root = post_message("<div>Root</div>")
    membership(@user).update!(muted: false)
    reply(root, "<div>First</div>")
    participation(@bystander, root).update!(unread_count: 0)

    reply(root, mention("Muted Bystander"))
    assert_equal 1, participation(@bystander, root).unread_count

    participation(@user, root).update!(muted: true, unread_count: 0)
    reply(root, mention("Muted Me"))
    assert_equal 1, participation(@user, root).unread_count
  end

  # PCORE-384: a "be safe" fallback bumped any participation left at 0,
  # and only muted ones are left there
  test "a reply that mentions someone else leaves a muted thread's badge at 0" do
    root = post_message("<div>Root</div>")
    reply(root, "<div>First</div>")
    participation(@bystander, root).update!(muted: true, unread_count: 0)
    participation(@user, root).update!(unread_count: 0)

    reply(root, mention("Muted Me"))

    assert_equal 0, participation(@bystander, root).unread_count
    assert_equal 1, participation(@user, root).unread_count
  end

  test "a scheduled message mentioning a member who muted the channel bumps their badge when it posts" do
    post "/api/v1/channels/#{@channel.id}/scheduled_messages",
      params: { content: mention("Muted Me"), send_at: 1.hour.from_now.iso8601 }, as: :json
    assert_response :created

    travel 2.hours do
      SendScheduledMessagesJob.perform_now
    end

    assert_equal 1, Message.order(:id).last.mentions.where(user: @user).count
    assert_equal 1, membership(@user).unread_count
  end

  test "a bot's message mentioning a member who muted the channel bumps their badge" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Muted mentions bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)

    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: mention("Muted Me") } },
      headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :success

    assert_equal 1, membership(@user).unread_count
  end

  test "a member's message mentioning a bot that muted the channel bumps the bot's badge" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Muted mentions bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    bot_membership = bot.user.channel_memberships.find_by!(channel: @channel)
    bot_membership.update!(muted: true)

    post_message(mention("Muted mentions bot"))

    assert_equal 1, bot_membership.reload.unread_count
  end
end
