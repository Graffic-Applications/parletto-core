require "test_helper"

# Notification keywords (PCORE-253): a member's words that notify them like
# an @mention, matched as whole words regardless of case
class NotificationKeywordTest < ActiveSupport::TestCase
  setup do
    @created_objects = []
    @user = create_user("nk-author@example.com", "Keyword Author")
    @organization = create_organization("Notification Keywords Org")
    @channel = create_channel("nk-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("nk-ana@example.com", "Ana Keywords")
    @ana.notification_keywords.create!(keyword: "deploy")
  end

  test "keywords are stored squished and lowercase, once per user" do
    keyword = @ana.notification_keywords.create!(keyword: "  On   Call ")

    assert_equal "on call", keyword.keyword
    duplicate = @ana.notification_keywords.build(keyword: "DEPLOY")
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:keyword], "has already been taken"
  end

  test "a keyword is required and at most 40 characters" do
    assert_not @ana.notification_keywords.build(keyword: "   ").valid?
    assert_not @ana.notification_keywords.build(keyword: "a" * 41).valid?
    assert @ana.notification_keywords.build(keyword: "a" * 40).valid?
  end

  test "a user has at most 20 keywords" do
    19.times { |i| @ana.notification_keywords.create!(keyword: "word#{i}") }

    extra = @ana.notification_keywords.build(keyword: "one too many")
    assert_not extra.valid?
    assert_includes extra.errors[:base], "You can have up to 20 keywords"
    assert_equal 20, @ana.notification_keywords.count
  end

  test "a message with the keyword mentions the member, whatever the case" do
    message = post("<div>Ready to DEPLOY?</div>")

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end

  test "only a whole word matches" do
    message = post("<div>redeploy, deploys and deploy_bot are not it</div>")

    assert_empty message.mentions
  end

  test "punctuation around the keyword still matches" do
    assert_equal [ @ana.id ], post("<div>(deploy!)</div>").mentions.pluck(:user_id)
  end

  test "a keyword with a space or a dot matches as written" do
    @ana.notification_keywords.create!(keyword: "v2.0 release")

    assert_equal [ @ana.id ], post("<div>The V2.0 Release is out</div>").mentions.pluck(:user_id)
    assert_empty post("<div>v2x0 release</div>").mentions
  end

  test "the author's own message never notifies them" do
    @user.notification_keywords.create!(keyword: "deploy")

    message = post("<div>deploy now</div>")

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end

  test "a member who muted the channel is not notified" do
    @channel.channel_memberships.find_by(user: @ana).update!(notification_level: "muted")

    assert_empty post("<div>deploy now</div>").mentions
  end

  test "a member who chose only mentions is notified" do
    @channel.channel_memberships.find_by(user: @ana).update!(notification_level: "mentions")

    assert_equal [ @ana.id ], post("<div>deploy now</div>").mentions.pluck(:user_id)
  end

  test "someone outside the channel is neither notified nor added" do
    outsider = create_user("nk-outsider@example.com", "Olga Keywords")
    OrganizationMembership.create!(user: outsider, organization: @organization, role: "member")
    outsider.notification_keywords.create!(keyword: "deploy")

    message = post("<div>deploy now</div>")

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
    assert_not @channel.channel_memberships.exists?(user: outsider)
  end

  test "a reply in a thread the member muted does not notify them" do
    root = post("<div>release thread</div>")
    ThreadParticipation.create!(user: @ana, root_message: root, muted: true)

    reply = Message.create!(user: @user, channel: @channel, content: "<div>deploy done</div>", thread_root: root)
    MentionParserService.parse_and_create(message: reply, organization: @organization, sender_user: @user)

    assert_empty reply.mentions
  end

  test "a mention chip with the keyword in a name is not the keyword" do
    message = post(%(<div><figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Deploy Bot</span>","contentType":"text/x-mention"}'></figure> hi</div>))

    assert_not message.mentions.exists?(user: @ana)
  end

  test "an @mention and a keyword make one mention" do
    message = post(%(<div><span class="mention">@Ana Keywords</span> deploy</div>))

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end

  test "deleting the account removes the keywords" do
    @ana.anonymize!

    assert_empty NotificationKeyword.where(user: @ana)
  end

  private

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    ChannelMembership.create!(user: user, channel: @channel)
    user
  end

  def post(content)
    message = Message.create!(user: @user, channel: @channel, content: content)
    MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: @user)
    message
  end
end
