require "application_system_test_case"

# The ticket's repro (PCORE-479): a returning member's sidebar tells a
# mention from plain unreads, as in Slack. A plain post makes the
# channel bold with no number; a mention, in the channel or in a thread
# reply, numbers it and Your Mentions, live over the cable. Opening the
# channel clears both.
class MentionBadgesTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("mention-badges-bob@example.com", "Bob Badges")
    @author = create_user("mention-badges-ann@example.com", "Ann Author")
    @organization = create_organization("Mention Badges Org")
    @created_objects << OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("sign-offs")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel).update!(last_read_at: 1.minute.ago)
    ChannelMembership.find_or_create_by!(user: @author, channel: @channel)
    @root = post("Earlier question")
    @channel.channel_memberships.find_by!(user: @user).mark_as_read!
  end

  def post(text)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: @author,
      channel: @channel, organization: @organization)
  end

  def nav
    "nav[aria-label='Channels and direct messages']"
  end

  def channel_link
    find("#{nav} a[href='#{organization_organization_channel_path(@organization, @channel)}']")
  end

  def mentions_link
    find("#{nav} a[href$='/mentions']")
  end

  test "plain posts are bold, mentions are numbered live, and opening the channel clears them" do
    log_in_as(@user)
    visit "/organizations/#{@organization.id}"
    assert_selector "main", style: { transform: "none" }
    within(channel_link) { assert_no_selector "[data-sidebar-unread]" }

    post("Plain one")
    within(channel_link) { assert_selector "[data-sidebar-unread]", text: "sign-offs" }
    within(channel_link) { assert_no_selector "span.sr-only", visible: :all }

    post("<span>@#{@user.name}</span> please sign off")
    within(channel_link) { assert_selector "span.sr-only", text: "mention", visible: :all }
    assert_selector "#{nav} a", text: /sign-offs\s*1/
    assert_selector "#{nav} a[href$='/mentions']", text: /Your Mentions\s*1/

    # A reply only in its thread that mentions them counts too
    ThreadReplyService.create(message: Message.new(content: "<div>And here <span>@#{@user.name}</span></div>"),
      user: @author, channel: @channel, root_message: @root, organization: @organization)
    assert_selector "#{nav} a", text: /sign-offs\s*2/
    assert_selector "#{nav} a[href$='/mentions']", text: /Your Mentions\s*2/

    channel_link.click
    assert_selector "[data-message-id]", text: "please sign off"
    within(channel_link) { assert_no_selector "[data-sidebar-unread]" }
    within(channel_link) { assert_no_selector "span.sr-only", visible: :all }
    assert_no_selector "#{nav} a[href$='/mentions'] span.sr-only", visible: :all
  end
end
