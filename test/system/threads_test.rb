require "application_system_test_case"

# PCORE-234: a thread the user started gets a reply from someone else while
# the Threads page is open; the row shows "1 new reply" and the sidebar entry
# a dot. Opening it lands on the reply in the thread panel and, back on the
# page, both are gone.
class ThreadsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("threads-system@example.com", "Threads Starter")
    @organization = create_organization("Threads Org")
    @other = create_user("threads-replier@example.com", "Threads Replier")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("thread-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel).update!(last_read_at: Time.current)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)

    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @user, channel: @channel, organization: @organization)
    reply("I can, after lunch", user: @user)
    ThreadParticipation.find_by!(user: @user, root_message: @root).update!(unread_count: 0, last_read_at: Time.current)
    log_in_as(@user)
  end

  def reply(text, user: @other)
    message = Message.new(content: "<div>#{text}</div>")
    ThreadReplyService.create(message: message, user: user, channel: @channel, root_message: @root,
      organization: @organization)
    message
  end

  def threads_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_threads_path(@organization)}']")
  end

  def row
    find("[data-thread-row='#{@root.id}']")
  end

  test "a new reply shows live, and opening the thread clears it" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    within(threads_link) { assert_no_selector "[data-threads-dot]" }

    threads_link.click
    assert_current_path organization_organization_threads_path(@organization)
    within(row) do
      assert_text "#thread-room"
      assert_text "Who reviews the release?"
      assert_text "I can, after lunch"
      assert_no_text "new repl"
    end

    new_reply = reply("Thanks, ping me when done")

    within(row) do
      assert_text "1 new reply"
      assert_text "Thanks, ping me when done"
      assert_text "Threads Replier"
    end
    within(threads_link) { assert_selector "[data-threads-dot]", visible: :all }

    row.find("a").click
    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root.id,
      message: new_reply.id)
    assert_selector "[data-message-id='#{new_reply.id}']", text: "Thanks, ping me when done"
    within(threads_link) { assert_no_selector "[data-threads-dot]", visible: :all }
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count

    threads_link.click
    within(row) do
      assert_text "Thanks, ping me when done"
      assert_no_text "new repl"
    end
  end
end
