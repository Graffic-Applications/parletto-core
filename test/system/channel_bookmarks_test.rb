require "application_system_test_case"

# A member adds a bookmark from the channel header menu, sees it in
# the bar under the header, and removes it. Another member's bookmark arrives
# live over the cable.
class ChannelBookmarksSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("bookmarks-system@example.com", "Bookmarks System")
    @other = create_user("bookmarks-system-other@example.com", "Bookmarks Other")
    @organization = create_organization("Bookmarks Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("bookmarks-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    log_in_as(@user)
  end

  def bar
    find("nav[aria-label='Channel bookmarks']")
  end

  test "a member adds a bookmark, sees it in the bar and removes it" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "[data-testid=channel-intro]"
    assert_no_selector "nav[aria-label='Channel bookmarks']"

    find("button[aria-label='Channel actions']").click
    click_button "Add bookmark"
    fill_in "Link", with: "javascript:alert(1)"
    fill_in "Name", with: "Release runbook"
    click_button "Add"
    assert_text "Enter a link that starts with http:// or https://"

    fill_in "Link", with: "docs.example.com/runbook"
    click_button "Add"

    link = bar.find("a", text: "Release runbook")
    assert_equal "https://docs.example.com/runbook", link[:href]
    assert_equal "_blank", link[:target]
    assert_equal [ [ "Release runbook", "https://docs.example.com/runbook", @user.id ] ],
      @channel.channel_bookmarks.pluck(:title, :url, :created_by_id)

    # A teammate's bookmark shows up without a reload
    @channel.channel_bookmarks.create!(title: "Metrics", url: "https://grafana.example.com", created_by: @other)
    ChannelBookmark.broadcast_change(channel: @channel)
    assert bar.has_link?("Metrics", href: "https://grafana.example.com")

    link.hover
    bar.find("button[aria-label='Options for bookmark Release runbook']").click
    click_button "Remove bookmark"

    assert_no_link "Release runbook"
    assert bar.has_link?("Metrics")
    assert_equal [ "Metrics" ], @channel.channel_bookmarks.pluck(:title)
  end

  test "the bar scrolls sideways on a phone and its menu opens in view" do
    3.times { |i| @channel.channel_bookmarks.create!(title: "A long bookmark name #{i}", url: "https://example.com/#{i}", created_by: @other) }
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)

    visit organization_organization_channel_path(@organization, @channel)

    assert bar.has_link?("A long bookmark name 0")
    widths = page.evaluate_script("(() => { const n = document.querySelector('nav[aria-label=\"Channel bookmarks\"]'); return [n.scrollWidth, n.clientWidth, document.documentElement.scrollWidth]; })()")
    assert_operator widths[0], :>, widths[1], "three bookmarks overflow the bar, which scrolls"
    assert_operator widths[2], :<=, 390, "the page itself does not scroll sideways"
    # The Add button follows the last bookmark instead of covering one
    overlap = page.evaluate_script("(() => { const n = document.querySelector('nav[aria-label=\"Channel bookmarks\"]'); const add = n.querySelector('button[aria-label=\"Add bookmark\"]').getBoundingClientRect(); const last = [...n.querySelectorAll('li')].pop().getBoundingClientRect(); return add.left < last.right; })()")
    assert_equal false, overlap
    tap_height = page.evaluate_script("document.querySelector('nav[aria-label=\"Channel bookmarks\"] a').getBoundingClientRect().height")
    assert_operator tap_height, :>=, 44
    bar.find("button[aria-label='Options for bookmark A long bookmark name 0']").click
    menu = find("[role='menu']")
    assert_selector "[role='menuitem']", text: "Edit bookmark"
    rect = page.evaluate_script("(() => { const r = document.querySelector('[role=menu]').getBoundingClientRect(); return [r.left, r.right]; })()")
    assert_operator rect[0], :>=, 0
    assert_operator rect[1], :<=, 390
    menu.click_button "Edit bookmark"
    assert_field "Name", with: "A long bookmark name 0"
  ensure
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
  end
end
