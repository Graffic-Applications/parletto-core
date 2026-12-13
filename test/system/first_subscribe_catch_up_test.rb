require "application_system_test_case"

# A message posted after the page read the history but before its cable
# subscription was confirmed is broadcast to no one. It still shows once the
# subscription is confirmed, without a reload or a reconnect (PCORE-512).
class FirstSubscribeCatchUpSystemTest < ApplicationSystemTestCase
  # Holds NotificationsChannel#subscribed back, as a slow cable server would,
  # so the history fetch comes back before the confirmation
  module SlowSubscribe
    mattr_accessor :delay, default: 0

    def subscribed
      sleep SlowSubscribe.delay
      super
    end
  end
  NotificationsChannel.prepend(SlowSubscribe) unless NotificationsChannel <= SlowSubscribe

  def setup
    @created_objects = []
    @user = create_user("first-subscribe-viewer@example.com", "First Subscribe Viewer")
    @organization = create_organization("First Subscribe Org")
    @author = create_user("first-subscribe-author@example.com", "First Subscribe Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("first-subscribe-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }
  end

  def teardown
    SlowSubscribe.delay = 0
  end

  # Logs in at full speed, then visits with the subscription held back.
  # The block waits for the history; it must have loaded before the
  # confirmation for the race to happen.
  def visit_before_subscribed(path)
    log_in_as(@user)
    SlowSubscribe.delay = 3
    count_cable_connects
    visit path
    yield
    assert_equal 0, evaluate_script("window.__cableConnects"), "the page subscribed before the history loaded"
  end

  def post_unseen(&block)
    result = block.call
    assert_equal 0, evaluate_script("window.__cableConnects"), "the page subscribed before the post"
    result
  end

  test "a message posted before the first subscription shows in the channel" do
    visit_before_subscribed(organization_organization_channel_path(@organization, @channel)) do
      assert_selector "[data-testid=channel-intro]"
    end

    message = post_unseen do
      MessageCreationService.create(params: { content: "<div>Posted before the subscription</div>" },
        user: @author, channel: @channel, organization: @organization)
    end

    assert_selector "[data-message-id='#{message.id}']", text: "Posted before the subscription", wait: 10
  end

  test "a reply posted before the first subscription shows in the open thread" do
    root = MessageCreationService.create(params: { content: "<div>Thread root</div>" },
      user: @author, channel: @channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>First reply</div>"), user: @author,
      channel: @channel, root_message: root, organization: @organization)

    visit_before_subscribed(organization_organization_channel_thread_path(@organization, @channel, root)) do
      within("[aria-label='Thread']") { assert_text "First reply" }
    end

    reply = Message.new(content: "<div>Reply before the subscription</div>")
    post_unseen do
      ThreadReplyService.create(message: reply, user: @author, channel: @channel, root_message: root,
        organization: @organization)
    end

    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{reply.id}']", text: "Reply before the subscription", wait: 10
    end
  end

  # A notification's click loads the thread's URL: the panel marks it read
  # before the subscription is confirmed, so the thread_unread_counts answer
  # reaches no one. The sidebar's Threads count still drops (PCORE-582).
  test "a thread opened before the first subscription clears the sidebar Threads count" do
    root = MessageCreationService.create(params: { content: "<div>Thread root</div>" },
      user: @user, channel: @channel, organization: @organization)
    reply = Message.new(content: "<div>Unseen reply</div>")
    ThreadReplyService.create(message: reply, user: @author, channel: @channel, root_message: root,
      organization: @organization)
    assert_equal 1, ThreadParticipation.find_by!(user: @user, root_message: root).unread_count

    threads_link = "nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_threads_path(@organization)}']"
    participation = ThreadParticipation.find_by!(user: @user, root_message: root)
    visit_before_subscribed(organization_organization_channel_thread_path(@organization, @channel, root, message: reply.id)) do
      within("[aria-label='Thread']") { assert_text "Unseen reply" }
      deadline = Time.current + Capybara.default_max_wait_time
      sleep 0.1 while participation.reload.unread_count.positive? && Time.current < deadline
      assert_equal 0, participation.unread_count
    end

    within(threads_link) do
      assert_no_selector "[data-threads-count]", visible: :all, wait: 10
      assert_no_selector "[data-sidebar-unread]"
    end
  end
end
