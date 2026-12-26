require "application_system_test_case"

# With a thread open, another person's edit or delete of a reply shows in
# the panel without reopening it, live and after the cable reconnects; and
# in the channel for a message further back than the newest page.
class ThreadReplyEditDeleteLiveSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("thread-edit-viewer@example.com", "Thread Viewer")
    @organization = create_organization("Thread Edit Org")
    @author = create_user("thread-edit-author@example.com", "Thread Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("thread-edit-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }

    @root = MessageCreationService.create(params: { content: "<div>Release checklist</div>" },
      user: @author, channel: @channel, organization: @organization)
    @replies = [ "Tag the build", "Write the notes", "Ping support" ].map do |text|
      reply = Message.new(content: "<div>#{text}</div>")
      ThreadReplyService.create(message: reply, user: @author, channel: @channel,
        root_message: @root, organization: @organization)
      reply
    end
  end

  def open_thread
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_thread_path(@organization, @channel, @root) }
    assert_selector "main", style: { transform: "none" }
    within("[aria-label='Thread']") do
      @replies.each { |reply| assert_selector "[data-message-id='#{reply.id}']", text: reply.content.to_plain_text }
    end
  end

  def edit_and_delete_replies
    MessageEditService.update(message: @replies[0], params: { content: "<div>Tag the build, then sign it</div>" },
      user: @author, organization: @organization)
    MessageDeletionService.delete(message: @replies[1], user: @author, organization: @organization)
  end

  def assert_thread_shows_edit_and_delete
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{@replies[0].id}']", text: "Tag the build, then sign it", wait: 15
      within("[data-message-id='#{@replies[0].id}']") { assert_text "(edited)" }
      assert_selector "[data-message-id='#{@replies[1].id}']", text: "This message was deleted"
      assert_no_text "Write the notes"
      assert_selector "[data-message-id='#{@replies[2].id}']", text: "Ping support"
    end
  end

  test "another person's edit and delete of a reply show live in the open thread" do
    open_thread
    edit_and_delete_replies
    assert_thread_shows_edit_and_delete
  end

  # As in Slack, "N replies" under the root, following replies as they come
  # and go (PCORE-768)
  test "the replies line under the root counts a new reply and a deleted one live" do
    open_thread
    count_line = "[data-thread-root] + [role='separator'][data-reply-count-divider]"
    within("[aria-label='Thread']") { assert_selector count_line, text: "3 replies" }

    reply = Message.new(content: "<div>Ship it</div>")
    ThreadReplyService.create(message: reply, user: @author, channel: @channel,
      root_message: @root, organization: @organization)
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{reply.id}']", text: "Ship it", wait: 15
      assert_selector count_line, text: "4 replies"
    end

    MessageDeletionService.delete(message: @replies[1], user: @author, organization: @organization)
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{@replies[1].id}']", text: "This message was deleted", wait: 15
      assert_selector count_line, text: "3 replies"
    end
  end

  test "an edit and a delete made while disconnected show in the thread after reconnecting" do
    open_thread
    NotificationBroadcaster.stub(:deliver, nil) do
      NotificationBroadcaster.stub(:deliver_to_users, nil) { edit_and_delete_replies }
    end
    drop_cable_connections
    assert_thread_shows_edit_and_delete
  end

  # The channel's live handler used to read only the newest page, so an
  # edit or delete of a message further back was missed
  test "an edit and a delete of older channel messages, away from the newest page, show live" do
    history = Array.new(60) do |i|
      MessageCreationService.create(params: { content: "<div>History line #{i}</div>" },
        user: @author, channel: @channel, organization: @organization)
    end
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel, message: history[5].id) }
    assert_selector "main", style: { transform: "none" }
    within("#messages") { assert_selector "[data-message-id='#{history[6].id}']", text: "History line 6" }

    MessageEditService.update(message: history[5], params: { content: "<div>History line 5, corrected</div>" },
      user: @author, organization: @organization)
    MessageDeletionService.delete(message: history[6], user: @author, organization: @organization)

    within("#messages") do
      assert_selector "[data-message-id='#{history[5].id}']", text: "History line 5, corrected"
      assert_selector "[data-message-id='#{history[6].id}']", text: "This message was deleted"
      assert_no_text "History line 6"
    end
  end
end
