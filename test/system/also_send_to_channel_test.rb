require "application_system_test_case"

# PCORE-230: "Also send to #channel" under the thread composer posts the
# reply in the channel's timeline too, with a "replied to a thread" link
# back to it in its thread.
class AlsoSendToChannelTest < ApplicationSystemTestCase
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("also-send-system@example.com", "Also Send System")
    @other = create_user("also-send-other@example.com", "Also Send Other")
    @organization = create_organization("Also Send Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("also-send-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = Message.create!(user: @other, channel: @channel, content: "<div>Thread root</div>")
    log_in_as(@user)
  end

  test "a reply with the box ticked shows in the channel with a link to its thread" do
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "#{REPLY_EDITOR}:focus"

    check "Also send to #also-send-room"
    find(REPLY_EDITOR).send_keys("Broadcast reply", :enter)

    within("#messages") do
      assert_text "Broadcast reply"
      assert_link "replied to a thread"
    end
    # Cleared after the reply, so the next one stays in the thread
    assert_no_checked_field "Also send to #also-send-room"
    reply = @channel.messages.find_by!(plain_text: "Broadcast reply")
    assert reply.also_in_channel?
    assert_equal @root.id, reply.thread_root_id

    find(REPLY_EDITOR).send_keys("Thread only reply", :enter)
    assert_selector "[data-message-id]", text: "Thread only reply"
    within("#messages") { assert_no_text "Thread only reply" }

    # After a reload it is still in the timeline, and its line opens the thread on it
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") do
      assert_text "Broadcast reply"
      assert_no_text "Thread only reply"
      click_on "replied to a thread"
    end
    assert_selector "[data-message-id='#{reply.id}'][data-link-highlight]", text: "Broadcast reply"
    assert_text "Thread only reply"
  end

  test "someone else's reply sent to the channel arrives live in the timeline" do
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Thread root" }

    ThreadReplyService.create(
      message: Message.new(content: "<div>Live broadcast reply</div>", also_in_channel: true),
      user: @other, channel: @channel, root_message: @root, organization: @organization
    )

    within("#messages") do
      assert_text "Live broadcast reply"
      assert_link "replied to a thread"
    end
  end
end
