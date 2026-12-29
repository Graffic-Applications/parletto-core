require "application_system_test_case"

# Slack's × on a link preview (PCORE-647): the author removes it in their
# browser, and it disappears without a reload for someone else with the
# channel open. Nobody else gets the ×. "Remove preview" in More actions
# does the same, and an edit doesn't bring the card back (PCORE-868). And the
# organization's "Show link previews" switch in Settings → Details hides
# every card.
class LinkPreviewRemovalSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("preview-x-author@example.com", "Ada Author")
    @organization = create_organization("Preview Removal Live Org")
    @other = create_user("preview-x-reader@example.com", "Bo Reader")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("preview-x-room")
    [ @user, @other ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }

    @message = @channel.messages.create!(user: @user, content: "<div>See https://example.com/post</div>")
    @message.create_link_preview!(url: "https://example.com/post", title: "A post", description: "About things",
      site_name: "Example", fetched_at: Time.current)
    ChannelMembership.where(channel: @channel).update_all(unread_count: 0, last_read_at: Time.current)
  end

  def message_selector
    "#messages [data-message-id='#{@message.id}']"
  end

  # await_cable_subscription watches the default session only
  def open_channel(await_cable: true)
    path = organization_organization_channel_path(@organization, @channel)
    await_cable ? await_cable_subscription { visit path } : visit(path)
    assert_selector "main", style: { transform: "none" }
    assert_selector message_selector, text: "See https://example.com/post"
  end

  test "the author removes the preview and it vanishes live for someone else" do
    log_in_as(@other)
    open_channel
    within(message_selector) do
      assert_selector "[data-testid='link-preview']", text: "A post"
      # Only the author gets the ×
      assert_no_selector "button[aria-label='Remove link preview']", visible: :all
    end

    using_session(:author) do
      log_in_as(@user)
      open_channel(await_cable: false)
      within(message_selector) do
        find("[data-testid='link-preview']").hover
        find("button[aria-label='Remove link preview']").click
        assert_no_selector "[data-testid='link-preview']"
        assert_no_text "(edited)"
      end
    end

    within(message_selector) do
      assert_no_selector "[data-testid='link-preview']"
      assert_text "See https://example.com/post"
      assert_no_text "(edited)"
    end
    assert_nil @message.reload.link_preview
    assert_equal "https://example.com/post", @message.link_preview_removed_url

    # Still gone after a reload
    open_channel(await_cable: false)
    within(message_selector) { assert_no_selector "[data-testid='link-preview']" }
  end

  test "Remove preview in More actions removes it live, and an edit doesn't bring it back" do
    log_in_as(@other)
    open_channel
    within(message_selector) { assert_selector "[data-testid='link-preview']", text: "A post" }

    using_session(:author) do
      log_in_as(@user)
      open_channel(await_cable: false)
      choose_message_action(find(message_selector), "Remove preview")
      within(message_selector) { assert_no_selector "[data-testid='link-preview']" }

      choose_message_action(find(message_selector), "Edit message")
      within("[role='dialog']") do
        editor = find("trix-editor[aria-label='Edit message']", text: "See https://example.com/post")
        editor.click
        editor.send_keys(:end, " again")
        click_button "Save"
      end
      assert_no_selector "[role='dialog']"
      within(message_selector) { assert_text "See https://example.com/post again" }
    end

    within(message_selector) do
      assert_text "See https://example.com/post again"
      assert_no_selector "[data-testid='link-preview']"
    end

    # The job the edit enqueued fetches nothing
    fetched = []
    LinkPreviewFetcher.stub(:fetch, ->(url) { fetched << url; { url: url, title: "Back again" } }) do
      LinkPreviewJob.perform_now(@message.reload)
    end
    assert_empty fetched
    assert_nil @message.reload.link_preview

    open_channel(await_cable: false)
    within(message_selector) do
      assert_text "See https://example.com/post again"
      assert_no_selector "[data-testid='link-preview']"
    end
  end

  test "an owner turns link previews off in Settings → Details and the cards go" do
    log_in_as(@user)
    visit organization_organization_settings_details_path(@organization)
    within("section[aria-labelledby='link-previews-heading']") do
      checkbox = find_field("Show link previews")
      assert checkbox.checked?
      checkbox.uncheck
    end
    assert_text "Link previews are off"
    assert_not @organization.reload.link_previews_enabled?

    open_channel(await_cable: false)
    within(message_selector) { assert_no_selector "[data-testid='link-preview']" }
    assert @message.reload.link_preview, "hidden, not deleted"
  end
end
