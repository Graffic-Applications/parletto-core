require "test_helper"
require "minitest/mock"

# @channel and @here (PCORE-218)
class MentionKeywordsTest < ActiveSupport::TestCase
  include MessagesHelper

  setup do
    # The test environment's null store would forget every connection
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new

    @created_objects = []
    @user = create_user("keywords-author@example.com", "Keyword Author")
    @organization = create_organization("Mention Keywords Org")
    @channel = create_channel("keywords")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("keywords-ana@example.com", "Ana Online")
    @ben = member("keywords-ben@example.com", "Ben Offline")
    @outsider = create_user("keywords-outsider@example.com", "Olga Outsider")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    Presence.connect(@organization.id, @ana.id, "ana-tab")
    Presence.connect(@organization.id, @user.id, "author-tab")
  end

  teardown do
    Rails.cache = @cache
  end

  test "@channel mentions every member but the author, and adds nobody to the channel" do
    message = post("<div>Heads up @channel</div>")

    assert_equal [ @ana, @ben ].map(&:id).sort, message.mentions.pluck(:user_id).sort
    assert_not @channel.channel_memberships.exists?(user: @outsider)
  end

  test "@here mentions only members who are online" do
    message = post("<div>@here standup?</div>")

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end

  test "@here treats a member who hides their presence as offline" do
    @ana.update!(presence_visible: false)

    message = post("<div>@HERE standup?</div>")

    assert_empty message.mentions
  end

  test "the keyword picked from the suggestions counts like a typed one" do
    message = post("<div>#{chip('@channel')} lunch</div>")

    assert_equal [ @ana, @ben ].map(&:id).sort, message.mentions.pluck(:user_id).sort
  end

  test "the keyword wins over a user named channel" do
    named_channel = create_user("keywords-named@example.com", "channel")
    OrganizationMembership.create!(user: named_channel, organization: @organization, role: "member")

    message = post("<div>#{chip('@channel')}</div>")

    assert_not message.mentions.exists?(user: named_channel)
    assert_not @channel.channel_memberships.exists?(user: named_channel)
  end

  test "a person whose name starts with a keyword is not the keyword" do
    channel_team = member("keywords-team@example.com", "Channel Team")

    message = post("<div>#{chip('@Channel Team')}</div>")

    assert_equal [ channel_team.id ], message.mentions.pluck(:user_id)
  end

  test "only a whole word is a keyword" do
    message = post("<div>mail me at me@here.com about @channels and @here-ish</div>")

    assert_empty message.mentions
  end

  test "members who muted the channel are left out" do
    @channel.channel_memberships.find_by(user: @ben).update!(muted: true)

    message = post("<div>@channel</div>")

    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end

  test "DMs ignore the keywords" do
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm, name: "dm-keywords")
    ChannelMembership.create!(user: @user, channel: dm)
    ChannelMembership.create!(user: @ana, channel: dm)

    message = post("<div>@channel @here</div>", channel: dm)

    assert_empty message.mentions
  end

  test "in a thread @channel mentions every channel member, not just the participants" do
    root = post("<div>Root</div>")
    reply = Message.new(content: "<div>@channel look</div>")

    result = ThreadReplyService.create(message: reply, user: @user, channel: @channel, root_message: root, organization: @organization)

    assert result.success
    assert_equal [ @ana, @ben ].map(&:id).sort, reply.mentions.pluck(:user_id).sort
  end

  test "in a thread members who muted it are left out" do
    root = post("<div>Root</div>")
    ThreadParticipation.create!(user: @ben, root_message: root, muted: true)
    reply = Message.new(content: "<div>@channel look</div>")

    ThreadReplyService.create(message: reply, user: @user, channel: @channel, root_message: root, organization: @organization)

    assert_equal [ @ana.id ], reply.mentions.pluck(:user_id)
  end

  test "a new message with @channel sends each member a mention notification" do
    deliveries = []
    deliver = ->(user:, payload:) { deliveries << [ user.id, payload[:type] ] }

    NotificationBroadcaster.stub(:deliver, deliver) do
      MessageCreationService.create(params: { content: "<div>@channel</div>" }, user: @user, channel: @channel, organization: @organization)
    end

    assert_includes deliveries, [ @ana.id, "mention" ]
    assert_includes deliveries, [ @ben.id, "mention" ]
    assert_includes deliveries, [ @user.id, "own_message" ]
    assert_not_includes deliveries, [ @user.id, "mention" ]
  end

  test "the rendered keyword is highlighted and marked" do
    html = highlight_mentions("<div>Hi @channel and @here, ask @Ana</div>")
    doc = Nokogiri::HTML::DocumentFragment.parse(html)

    assert_equal %w[channel here], doc.css("span.mention[data-mention-keyword]").map { |s| s["data-mention-keyword"] }
    # A typed name isn't a mention (PCORE-397)
    assert_equal 2, doc.css("span.mention").size
  end

  private

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    ChannelMembership.create!(user: user, channel: @channel)
    user
  end

  def post(content, channel: @channel)
    message = Message.create!(user: @user, channel: channel, content: content)
    MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: @user)
    message
  end

  def chip(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
