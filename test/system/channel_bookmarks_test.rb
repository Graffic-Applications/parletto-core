require "application_system_test_case"

# The bookmarks bar under a computer's channel header: a member adds a
# bookmark from the bar's Add pill, edits it, moves it and removes it, and
# another member's bookmark arrives live over the cable. Those that don't fit
# collapse into "+N". A phone has no bar: its bookmarks are in the channel
# details.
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

  def bar_titles
    bar.all("li a").map(&:text)
  end

  def open_options(title)
    link = bar.find("a", text: title, exact_text: true)
    wait_until_still(link)
    link.hover
    bar.find("button[aria-label='Options for bookmark #{title}']").click
  end

  test "a member adds a bookmark from the bar, edits, moves and removes it" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "[data-testid=channel-intro]"
    # An empty bar is just the Add pill, 32px tall
    assert_equal "Add bookmark", bar.text
    assert_equal 32, page.evaluate_script("document.querySelector('nav[aria-label=\"Channel bookmarks\"]').getBoundingClientRect().height").round

    bar.click_button "Add bookmark"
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
    assert_equal [ "Release runbook", "Metrics" ], bar_titles

    open_options("Release runbook")
    click_button "Edit bookmark"
    fill_in "Name", with: "Runbook"
    click_button "Save"
    assert bar.has_link?("Runbook", exact_text: true)

    open_options("Metrics")
    assert_no_selector "[role='menuitem']", text: "Move right"
    click_button "Move left"
    assert bar.has_selector?("li:first-child a", text: "Metrics")
    assert_equal [ "Metrics", "Runbook" ], bar_titles
    assert_equal [ "Metrics", "Runbook" ], @channel.channel_bookmarks.ordered.pluck(:title)

    open_options("Runbook")
    click_button "Remove bookmark"
    assert_no_link "Runbook"
    assert_equal [ "Metrics" ], bar_titles
    assert_equal [ "Metrics" ], @channel.channel_bookmarks.pluck(:title)
  end

  test "in a 1024px window eight bookmarks collapse the rest into +N" do
    8.times do |i|
      @channel.channel_bookmarks.create!(title: "Quarterly planning doc #{i + 1}", url: "https://example.com/#{i + 1}", created_by: @other)
    end
    page.current_window.resize_to(1024, 768)

    visit organization_organization_channel_path(@organization, @channel)

    assert bar.has_link?("Quarterly planning doc 1")
    shown = bar_titles
    assert_operator shown.size, :<, 8
    more = bar.find("button", text: "+#{8 - shown.size}")
    assert_equal "#{8 - shown.size} more bookmarks", more["aria-label"]
    # Nothing in the bar is cut off: every pill, then +N, then Add
    edges = page.evaluate_script(<<~JS)
      (() => {
        const nav = document.querySelector('nav[aria-label="Channel bookmarks"]');
        const right = (el) => el.getBoundingClientRect().right;
        return [
          ...[...nav.querySelectorAll("li")].map(right),
          right(nav.querySelector('button[aria-haspopup="menu"]:not([aria-label^="Options"])')),
          right(nav.querySelector('button[aria-label="Add bookmark"]')),
          right(nav),
        ];
      })()
    JS
    assert_equal edges.sort, edges

    more.click
    within("[role='menu'][aria-label='More bookmarks']") do
      assert_equal (shown.size + 1..8).map { |i| "Quarterly planning doc #{i}" }, all("a").map(&:text)
      assert_link "Quarterly planning doc 8", href: "https://example.com/8"
    end
  end

  test "a phone has no bar, and adds and removes bookmarks in the channel details" do
    @channel.channel_bookmarks.create!(title: "Metrics", url: "https://grafana.example.com", created_by: @other)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "[data-testid=channel-intro]"
    assert_no_selector "nav[aria-label='Channel bookmarks']"

    find("button[data-channel-details]").click
    within("[data-testid='channel-details']") do
      assert_link "Metrics", href: "https://grafana.example.com"
      click_button "Add bookmark"
    end
    fill_in "Link", with: "docs.example.com/runbook"
    fill_in "Name", with: "Runbook"
    click_button "Add"
    assert_no_selector "[role='dialog']", text: "Add a bookmark"

    find("button[data-channel-details]").click
    within("[data-testid='channel-details'] ul[aria-label='Bookmarks']") do
      assert_link href: "https://docs.example.com/runbook"
      assert_equal [ "Metrics", "Runbook" ], all("a").map { |a| a.find("span span", match: :first).text }
      remove = find("button[aria-label='Remove Metrics']")
      assert_operator remove.evaluate_script("this.getBoundingClientRect().height"), :>=, 44
      remove.click
      assert_no_link "Metrics"
      assert_link "Runbook", href: "https://docs.example.com/runbook"
    end
    assert_equal [ "Runbook" ], @channel.channel_bookmarks.pluck(:title)
  end
end
