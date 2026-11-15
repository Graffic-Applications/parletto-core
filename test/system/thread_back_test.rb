require "application_system_test_case"

# The browser's back button from an open thread closes it along with its
# URL. The thread panel used to stay open on the channel's URL (PCORE-450).
class ThreadBackTest < ApplicationSystemTestCase
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("thread-back@example.com", "Thread Back")
    @organization = create_organization("Thread Back Org")
    @channel = create_channel("thread-back-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root</div>")
    log_in_as(@user)
  end

  test "back from a thread opened in the channel closes it" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    message = find("[data-message-id='#{@root.id}']")
    message.hover
    message.find("button[aria-label='Reply in thread']").click
    assert_selector REPLY_EDITOR
    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root)

    page.go_back

    assert_no_selector REPLY_EDITOR
    assert_current_path organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Thread root" }
  end
end
