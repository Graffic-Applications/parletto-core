require "application_system_test_case"

# A link preview of a YouTube or Vimeo video plays it in place, as Slack's
# video unfurls (PCORE-909): a play button on the card, and a click swaps it
# for the youtube-nocookie / player.vimeo iframe, which the CSP's frame-src
# allows. Opening a second video closes the first. The players themselves
# are blocked here, so the test never reaches YouTube or Vimeo.
class LinkPreviewVideoTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  CARD = "[data-testid='link-preview']".freeze
  PLAY = "[data-testid='link-preview-play']".freeze

  def setup
    @created_objects = []
    @user = create_user("preview-video@example.com", "Video Watcher")
    @organization = create_organization("Preview Video Org")
    @channel = create_channel("videos")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @youtube = post_with_preview("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42", "A YouTube video", "YouTube")
    @vimeo = post_with_preview("https://vimeo.com/76979871", "A Vimeo video", "Vimeo")
    cdp("Network.enable")
    cdp("Network.setBlockedURLs", urls: [ "*youtube-nocookie.com*", "*player.vimeo.com*" ])
    log_in_as(@user)
  end

  def teardown
    cdp("Network.setBlockedURLs", urls: [])
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a click plays the video in place, and a second video closes the first" do
    open_channel
    page.execute_script(<<~JS)
      window.cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => window.cspViolations.push(e.violatedDirective + " " + e.blockedURI));
    JS
    assert_selector "#{CARD} #{PLAY}", count: 2
    assert_no_selector "iframe"
    save_screenshot_if_requested("link-preview-video")

    within(row(@youtube)) do
      assert_link "A YouTube video", href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42"
      find(PLAY).click
      assert_selector "iframe[src='https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&start=42']" \
                      "[allow='autoplay; fullscreen; picture-in-picture']"
      assert_no_selector PLAY
    end
    save_screenshot_if_requested("link-preview-video-playing")

    within(row(@vimeo)) do
      find(PLAY).click
      assert_selector "iframe[src='https://player.vimeo.com/video/76979871?autoplay=1&dnt=1']"
    end
    assert_selector "iframe", count: 1
    within(row(@youtube)) { assert_selector PLAY }

    within(row(@vimeo)) do
      click_button "Close video"
      assert_selector PLAY
    end
    assert_no_selector "iframe"
    assert_empty page.evaluate_script("window.cspViolations"), "frame-src allows both players"
  end

  test "on a phone the 16:9 player fits the card" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    open_channel

    within(row(@youtube)) do
      find(PLAY).click
      iframe = find("iframe")
      width, height, right = evaluate_script(
        "(r => [r.width, r.height, r.right])(arguments[0].getBoundingClientRect())", iframe.native
      )
      assert_in_delta width * 9 / 16, height, 1
      assert_operator right, :<=, 390
      assert_operator width, :>, 250
    end
    save_screenshot_if_requested("link-preview-video-phone")
  end

  private

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector CARD, count: 2
  end

  def row(record)
    "article[data-message-id='#{record.id}']"
  end

  def post_with_preview(url, title, site_name)
    message = Message.create!(user: @user, channel: @channel, content: "<div>Watch #{url}</div>", has_link: true)
    message.create_link_preview!(url: url, title: title, description: "What the video is about.",
                                 site_name: site_name, fetched_at: Time.current)
    message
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
