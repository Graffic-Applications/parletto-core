require "application_system_test_case"

# On a phone, a thread opened from a notification or a link says which
# conversation it is in, under "Thread", and tapping that goes there
# (PCORE-748). The desktop panel keeps "Thread" alone.
class ThreadHeaderChannelTest < ApplicationSystemTestCase
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("thread-header-viewer@example.com", "Thread Viewer")
    @organization = create_organization("Thread Header Org")
    @friend = create_user("thread-header-friend@example.com", "Dana Whitfield")
    OrganizationMembership.create!(user: @friend, organization: @organization, role: "member")
    @channel = create_channel("general-chat")
    [ @user, @friend ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @root = thread_in(@channel, "Who has the release notes?")
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  def thread_in(channel, text)
    root = MessageCreationService.create(params: { content: "<div>#{text}</div>" },
      user: @friend, channel: channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>I do</div>"), user: @friend,
      channel: channel, root_message: root, organization: @organization)
    root
  end

  def on_phone
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
  end

  def channel_line
    find("button[data-thread-channel]")
  end

  test "on a phone, a thread opened from its URL shows its channel and goes to it" do
    on_phone
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)

    assert_equal "#general-chat", channel_line.text
    assert_equal "Go to #general-chat", channel_line["aria-label"]
    channel_line.click

    assert_no_selector "button[data-thread-channel]"
    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert_selector "[data-message-id='#{@root.id}']"
  end

  test "on a phone, a DM thread shows the person's name" do
    dm = Channel.find_or_create_dm([ @user.id, @friend.id ], @organization)
    root = thread_in(dm, "Lunch?")
    on_phone
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, dm, root)

    assert_equal "Dana Whitfield", channel_line.text
  end

  test "the desktop thread panel shows Thread alone" do
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)

    assert_selector "[aria-label='Thread'] [data-message-id]"
    assert_no_selector "button[data-thread-channel]"
  end
end
