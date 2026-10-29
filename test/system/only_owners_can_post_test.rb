require "application_system_test_case"

# PCORE-248: in an announcement channel a member sees a notice instead of the
# composer, but still reacts and replies in threads. An owner turns the
# setting on from the channel header menu.
class OnlyOwnersCanPostSystemTest < ApplicationSystemTestCase
  NOTICE = "Only organization owners can post in this channel".freeze
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("announce-system-owner@example.com", "Announce Owner")
    @member = create_user("announce-system-member@example.com", "Announce Member")
    @organization = create_organization("Announce System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("announcements")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @member, channel: @channel)
    @announcement = Message.create!(user: @user, channel: @channel, content: "<div>Office closed Friday</div>")
  end

  test "a member sees the notice instead of the composer, and still reacts and replies in the thread" do
    @channel.update!(only_owners_can_post: true)
    log_in_as(@member)

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    assert_selector "[role='status']", text: NOTICE
    assert_no_selector "trix-editor[aria-label='Message #announcements']"

    message = find("#messages [data-message-id='#{@announcement.id}']")
    message.hover
    within(message) { all("button[title='Add reaction']", minimum: 1).first.click }
    within(message) { assert_selector "button[title='Announce Member']" }
    assert_equal 1, @announcement.reactions.where(user: @member).count

    visit organization_organization_channel_thread_path(@organization, @channel, @announcement)
    assert_selector "#{REPLY_EDITOR}:focus"
    # A reply stays in the thread: there is no "Also send to #announcements"
    assert_no_field "Also send to #announcements"
    find(REPLY_EDITOR).send_keys("Thanks for the heads-up", :enter)

    assert_selector "[data-message-id]", text: "Thanks for the heads-up"
    assert_equal [ "Thanks for the heads-up" ], @announcement.replies.map(&:plain_text)
  end

  test "an owner turns it on from the channel menu and keeps the composer" do
    log_in_as(@user)

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    find("button[aria-label='Channel actions']").click
    find("button[role='menuitemcheckbox'][aria-checked='false']", text: "Only owners can post").click

    assert_text "Only owners can post in this channel now"
    assert @channel.reload.only_owners_can_post?
    assert_selector "trix-editor[aria-label='Message #announcements']"
    assert_no_text NOTICE

    find("button[aria-label='Channel actions']").click
    assert_selector "button[role='menuitemcheckbox'][aria-checked='true']", text: "Only owners can post"
  end
end
