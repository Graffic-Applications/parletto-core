require "application_system_test_case"

# PCORE-380: an archived channel refuses thread replies (PCORE-375), so its
# thread panel shows a note instead of the "Reply in thread" composer. The
# replies already there stay readable.
class ArchivedChannelThreadSystemTest < ApplicationSystemTestCase
  NOTE = "This channel is archived, so the thread takes no new replies.".freeze
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("archived-thread-owner@example.com", "Archived Owner")
    @organization = create_organization("Archived Thread Org")
    @channel = create_channel("old-projects")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Kickoff notes</div>")
    @reply = Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Agenda attached</div>")
  end

  test "an archived channel's thread shows the note instead of the reply composer" do
    @channel.update!(archived_at: Time.current)
    log_in_as(@user)

    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "main", style: { transform: "none" }

    assert_selector "[data-testid='thread-closed-note']", text: NOTE
    assert_selector "[data-message-id='#{@reply.id}']", text: "Agenda attached"
    assert_no_selector REPLY_EDITOR
  end

  test "an active channel's thread keeps the reply composer" do
    log_in_as(@user)

    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "main", style: { transform: "none" }

    assert_selector REPLY_EDITOR
    assert_no_text NOTE
  end
end
