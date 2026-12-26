require "application_system_test_case"

# On a phone the thread panel is full screen, but it kept the computer's
# left border: a grey line down the left edge, with everything inside
# starting at x=1. The border is now for computers only (PCORE-794).
class ThreadPanelPhoneTest < ApplicationSystemTestCase
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("thread-phone@example.com", "Thread Phone")
    @organization = create_organization("Thread Phone Org")
    @channel = create_channel("thread-phone-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root</div>")
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "on a 360px phone the thread panel has no left border and its content starts at x=0" do
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 800, deviceScaleFactor: 2, mobile: true)
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector REPLY_EDITOR
    assert_text "Also send to #thread-phone-room"

    panel = panel_metrics
    assert_equal "0px", panel["borderLeftWidth"], panel.inspect
    assert_equal 0, panel["left"], panel.inspect
    assert_equal 360, panel["width"], panel.inspect
    assert_equal 0, panel["alsoSendLeft"], panel.inspect
  end

  test "on a computer the thread panel keeps its left border" do
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector REPLY_EDITOR

    assert_equal "1px", panel_metrics["borderLeftWidth"]
  end

  private

  def panel_metrics
    page.evaluate_script(<<~JS)
      (() => {
        const editor = document.querySelector("#{REPLY_EDITOR.gsub('"', '\\"')}");
        let panel = editor;
        while (panel && getComputedStyle(panel).position !== "fixed") panel = panel.parentElement;
        const rect = panel.getBoundingClientRect();
        const label = [...panel.querySelectorAll("label")].find((el) => el.textContent.includes("Also send to"));
        return {
          borderLeftWidth: getComputedStyle(panel).borderLeftWidth,
          left: rect.left,
          width: rect.width,
          alsoSendLeft: label ? Math.floor(label.getBoundingClientRect().left) : null,
        };
      })()
    JS
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
