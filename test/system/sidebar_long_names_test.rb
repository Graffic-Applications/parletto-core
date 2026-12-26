require "application_system_test_case"

# On a phone a long channel name stays on one line in the sidebar and ends
# in an ellipsis, as in Slack, so its row is as tall as the others and its
# mention badge stays in view (PCORE-792). The desktop sidebar still wraps it.
class SidebarLongNamesTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  LONG_NAME = "quarterly-planning-and-roadmap-discussions-2027".freeze

  def setup
    @created_objects = []
    @user = create_user("long-names@example.com", "Long Names")
    @other = create_user("long-names-other@example.com", "Other Person")
    @organization = create_organization("Long Names Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @short, @long = [ "quiet-room", LONG_NAME ].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # A mention, so the long row has a badge to keep in view
    message = Message.create!(user: @other, channel: @long, content: "<div>Look here</div>")
    Mention.create!(message: message, user: @user)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a phone a long name is cut short on one line and the badge stays in the row" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 800, deviceScaleFactor: 3, mobile: true)
    visit "/organizations/#{@organization.id}"
    assert_selector "nav a", text: "quiet-room"
    long_row = row(@long)
    long_row.assert_selector "span.rounded-full", text: /\A1\b/

    assert_equal height_of(row(@short)), height_of(long_row)
    label = long_row.find("[data-sidebar-label]")
    assert_equal "ellipsis", style_of(label, "textOverflow")
    assert_operator evaluate_script("arguments[0].scrollWidth", label), :>, evaluate_script("arguments[0].clientWidth", label)

    badge = long_row.find("span.rounded-full", text: /\A1\b/)
    row_right = rect_of(long_row)["right"]
    badge_rect = rect_of(badge)
    assert_operator badge_rect["right"], :<=, row_right
    assert_operator badge_rect["width"], :>=, 20
    save_screenshot_if_requested("sidebar-long-names-phone")
  end

  test "the desktop sidebar still wraps a long name" do
    visit "/organizations/#{@organization.id}"
    assert_selector "nav a", text: "quiet-room"

    label = row(@long).find("[data-sidebar-label]")
    assert_equal "normal", style_of(label, "whiteSpace")
    assert_operator height_of(row(@long)), :>, height_of(row(@short))
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def rect_of(element)
    evaluate_script("arguments[0].getBoundingClientRect().toJSON()", element)
  end

  def height_of(element)
    rect_of(element)["height"]
  end

  def style_of(element, property)
    evaluate_script("getComputedStyle(arguments[0])[arguments[1]]", element, property)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
