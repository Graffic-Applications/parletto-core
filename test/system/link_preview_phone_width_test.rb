require "application_system_test_case"

# On a phone, a link preview with a long title fits the message column, with
# the title cut by an ellipsis, as in Slack. The title's `truncate` made the
# card's min-content the whole title, so `w-fit max-w-md` drew someone else's
# preview 448px wide in a 310px column, cut at the screen edge with no
# ellipsis. The author's own, in a flex row with its ×, already shrank
# (PCORE-761).
class LinkPreviewPhoneWidthTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  CARD = "[data-testid='link-preview']".freeze

  def setup
    @created_objects = []
    @user = create_user("preview-phone@example.com", "Preview Phone")
    @other = create_user("preview-phone-other@example.com", "Other Poster")
    @organization = create_organization("Preview Phone Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("phone-links")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    title = "A page with a really long title that runs well past the edge of a phone screen"
    @theirs = post_with_preview(@other, "https://example.com/theirs", title)
    @mine = post_with_preview(@user, "https://example.com/mine", title)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a long-titled preview fits the phone screen, with or without the author's ×" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector CARD, count: 2

    [ @theirs, @mine ].each do |message|
      within("article[data-message-id='#{message.id}']") do
        card = find(CARD)
        column = card.find(:xpath, "ancestor::div[contains(@class, 'min-w-0')][1]")
        assert_operator right_of(card), :<=, right_of(column)
        title = card.find("span", text: /\AA page with/)
        # Cut with an ellipsis, not by the screen edge
        assert evaluate_script("arguments[0].scrollWidth > arguments[0].clientWidth", title.native)
        assert_operator right_of(title), :<=, WIDTH
      end
    end

    remove = find("article[data-message-id='#{@mine.id}'] [data-testid='link-preview-remove']")
    assert_operator right_of(remove), :<=, WIDTH
    save_screenshot_if_requested("link-preview-phone")
  end

  private

  def post_with_preview(user, url, title)
    message = Message.create!(user: user, channel: @channel, content: "<div>Read #{url}</div>", has_link: true)
    message.create_link_preview!(url: url, title: title, description: "What the page is about.",
                                 site_name: "example.com", fetched_at: Time.current)
    message
  end

  def right_of(element)
    evaluate_script("arguments[0].getBoundingClientRect().right", element.native)
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
