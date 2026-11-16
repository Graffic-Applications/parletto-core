require "application_system_test_case"

# With a thread open, another person's edit or delete of its root shows in
# the panel without reopening it, live and after the cable reconnects. The
# panel used to keep the root it opened with (PCORE-461).
class ThreadRootEditLiveSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("thread-root-viewer@example.com", "Root Viewer")
    @organization = create_organization("Thread Root Org")
    @author = create_user("thread-root-author@example.com", "Root Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("thread-root-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }

    @root = MessageCreationService.create(params: { content: "<div>Release checklist</div>" },
      user: @author, channel: @channel, organization: @organization)
    @reply = Message.new(content: "<div>Tag the build</div>")
    ThreadReplyService.create(message: @reply, user: @author, channel: @channel,
      root_message: @root, organization: @organization)
  end

  def open_thread
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "main", style: { transform: "none" }
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{@root.id}']", text: "Release checklist"
      assert_selector "[data-message-id='#{@reply.id}']", text: "Tag the build"
    end
    Timeout.timeout(5) { sleep 0.05 until ActionCable.server.connections.any? }
  end

  def edit_root
    MessageEditService.update(message: @root, params: { content: "<div>Release checklist, v2</div>" },
      user: @author, organization: @organization)
  end

  def assert_thread_shows_edited_root
    within("[aria-label='Thread']") do
      assert_selector "[data-thread-root] [data-message-id='#{@root.id}']", text: "Release checklist, v2", wait: 15
      within("[data-thread-root]") { assert_text "(edited)" }
      assert_selector "[data-message-id='#{@reply.id}']", text: "Tag the build"
    end
  end

  test "another person's edit of the root shows live in the open thread" do
    open_thread
    edit_root
    assert_thread_shows_edited_root
    within("#messages") { assert_selector "[data-message-id='#{@root.id}']", text: "Release checklist, v2" }
  end

  test "an edit of the root made while disconnected shows in the thread after reconnecting" do
    open_thread
    NotificationBroadcaster.stub(:deliver, nil) do
      NotificationBroadcaster.stub(:deliver_to_users, nil) { edit_root }
    end
    ActionCable.server.connections.each { |connection| connection.close(reason: "test", reconnect: true) }
    assert_thread_shows_edited_root
  end

  test "another person's delete of the root shows it deleted and closes the thread" do
    open_thread
    MessageDeletionService.delete(message: @root, user: @author, organization: @organization)
    within("[aria-label='Thread']") do
      assert_selector "[data-thread-root] [data-message-id='#{@root.id}']", text: "This message was deleted", wait: 15
      assert_no_text "Release checklist"
      assert_selector "[data-message-id='#{@reply.id}']", text: "Tag the build"
    end
    # Beside the thread's list, where the reply form was
    assert_selector "[data-testid='thread-closed-note']", text: "closed to new replies"
  end
end
