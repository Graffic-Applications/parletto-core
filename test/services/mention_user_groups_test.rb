require "test_helper"

# @designers mentions the group's members who are in the channel (PCORE-223),
# with the same rules as @channel (PCORE-218).
class MentionUserGroupsTest < ActiveSupport::TestCase
  include MessagesHelper

  setup do
    @created_objects = []
    @user = create_user("groups-author@example.com", "Group Author")
    @organization = create_organization("Mention Groups Org")
    @channel = create_channel("groups")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("groups-ana@example.com", "Ana Designer")
    @ben = member("groups-ben@example.com", "Ben Designer")
    @carl = member("groups-carl@example.com", "Carl Developer")
    @dora = create_user("groups-dora@example.com", "Dora Elsewhere")
    OrganizationMembership.create!(user: @dora, organization: @organization, role: "member")
    @designers = UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
    @designers.member_ids = [ @user.id, @ana.id, @ben.id, @dora.id ]
  end

  test "a group mentions its members in the channel, not the author, and adds nobody" do
    message = post("<div>Review please @designers</div>")

    assert_equal [ @ana, @ben ].map(&:id).sort, message.mentions.pluck(:user_id).sort
    assert_not @channel.channel_memberships.exists?(user: @dora)
    assert_not ThreadParticipation.exists?(user: @ana)
  end

  test "the group picked from the suggestions counts like a typed one" do
    message = post("<div>#{chip('@designers')} lunch</div>")

    assert_equal [ @ana, @ben ].map(&:id).sort, message.mentions.pluck(:user_id).sort
  end

  test "typed handles are case-insensitive whole words" do
    assert_equal 2, post("<div>@Designers, hi</div>").mentions.count
    assert_empty post("<div>@designers-x or ops@designers.com</div>").mentions
  end

  test "another organization's group is not mentioned" do
    other_org = Organization.create!(name: "Mention Groups Other")
    UserGroup.create!(organization: other_org, handle: "devs", name: "Devs")

    assert_empty post("<div>@devs</div>").mentions
  end

  test "members who muted the channel are left out" do
    @channel.channel_memberships.find_by(user: @ben).update!(muted: true)

    assert_equal [ @ana.id ], post("<div>@designers</div>").mentions.pluck(:user_id)
  end

  test "a group and a keyword together mention each recipient once" do
    message = post("<div>@designers @channel</div>")

    assert_equal [ @ana, @ben, @carl ].map(&:id).sort, message.mentions.pluck(:user_id).sort
  end

  test "a group wins over a member who took its name later" do
    @carl.update!(name: "designers")

    message = post("<div>#{chip('@designers')}</div>")

    assert_equal [ @ana, @ben ].map(&:id).sort, message.mentions.pluck(:user_id).sort
  end

  test "DMs ignore groups" do
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm, name: "dm-groups")
    ChannelMembership.create!(user: @user, channel: dm)
    ChannelMembership.create!(user: @ana, channel: dm)

    assert_empty post("<div>@designers</div>", channel: dm).mentions
  end

  test "in a thread a group mentions its members in the channel" do
    root = post("<div>Root</div>")
    reply = Message.new(content: "<div>@designers look</div>")

    result = ThreadReplyService.create(message: reply, user: @user, channel: @channel, root_message: root, organization: @organization)

    assert result.success
    assert_equal [ @ana, @ben ].map(&:id).sort, reply.mentions.pluck(:user_id).sort
  end

  test "in a thread members who muted it are left out" do
    root = post("<div>Root</div>")
    ThreadParticipation.create!(user: @ben, root_message: root, muted: true)
    reply = Message.new(content: "<div>@designers look</div>")

    ThreadReplyService.create(message: reply, user: @user, channel: @channel, root_message: root, organization: @organization)

    assert_equal [ @ana.id ], reply.mentions.pluck(:user_id)
  end

  test "the rendered group is marked, and a person or unknown handle is not" do
    html = highlight_mentions("<div>Hi @designers, @nobody and @Ana</div>", organization: @organization)
    doc = Nokogiri::HTML::DocumentFragment.parse(html)

    assert_equal [ "designers" ], doc.css("span.mention[data-mention-group]").map { |s| s["data-mention-group"] }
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
