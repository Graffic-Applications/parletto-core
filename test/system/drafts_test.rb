require "application_system_test_case"

# A channel with an unsent draft gets a pencil in the sidebar, the
# Drafts page lists it and opens it with the text back in the composer, and
# sending it takes it off the list.
class DraftsSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("drafts-system@example.com", "Drafts System")
    @organization = create_organization("Drafts Org")
    @first = create_channel("drafts-first")
    @second = create_channel("drafts-second")
    [ @first, @second ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    log_in_as(@user)
  end

  test "a draft shows in the sidebar and Drafts, reopens in the composer and goes once sent" do
    visit organization_organization_channel_path(@organization, @first)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Half a thought")
    within(sidebar_row(@first)) { assert_selector "[data-testid='draft-marker'][aria-label='Draft']" }

    sidebar_row(@second).click
    assert_current_path organization_organization_channel_path(@organization, @second)
    assert_no_selector COMPOSER, text: "Half a thought"
    within(sidebar_row(@first)) { assert_selector "[data-testid='draft-marker']" }
    within(sidebar_row(@second)) { assert_no_selector "[data-testid='draft-marker']" }

    drafts_link.click
    within("[aria-label='Drafts']") do
      entry = find("li", text: "Half a thought")
      assert_match(/#drafts-first/, entry.text)
      entry.find("a").click
    end

    assert_current_path organization_organization_channel_path(@organization, @first)
    assert_selector COMPOSER, text: "Half a thought"
    # The restored draft has focus with the caret after its text
    assert_selector "#{COMPOSER}:focus"
    page.send_keys(" and the rest")
    assert_selector COMPOSER, text: "Half a thought and the rest"

    page.send_keys(:enter)
    assert_selector "#messages", text: "Half a thought and the rest"
    within(sidebar_row(@first)) { assert_no_selector "[data-testid='draft-marker']" }

    drafts_link.click
    assert_text "No drafts. Anything you type and don't send shows up here."
  end

  # As in Slack the unread row wins, and the pencil shows once it's read,
  # on the open channel's row too (PCORE-921)
  test "the pencil waits until the channel is read" do
    other = create_user("drafts-system-other@example.com", "Drafts Other")
    OrganizationMembership.create!(user: other, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: other, channel: @second)
    ChannelMembership.find_by!(user: @user, channel: @second).update!(last_read_at: 1.hour.ago)
    Message.create!(user: other, channel: @second, content: "<div>Something new</div>")
    Draft.create!(user: @user, organization: @organization, channel: @second, body: "<div>Waiting here</div>")

    visit organization_organization_channel_path(@organization, @first)
    assert_selector "main", style: { transform: "none" }
    within(sidebar_row(@second)) do
      assert_selector "[data-sidebar-unread]"
      assert_no_selector "[data-testid='draft-marker']"
    end

    sidebar_row(@second).click
    assert_selector COMPOSER, text: "Waiting here"
    within(sidebar_row(@second)) do
      assert_no_selector "[data-sidebar-unread]"
      assert_selector "[data-testid='draft-marker'][aria-label='Draft']"
    end
  end

  private

  def sidebar_row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def drafts_link
    find("nav a[href='#{organization_organization_drafts_path(@organization)}']")
  end
end
