require "application_system_test_case"

# PCORE-773: a file in Files never opens a new tab. A video plays in the
# app's player; on a phone a long press on a file (here in a channel's
# details, a Radix dialog that would take taps outside it) offers Share or
# Download, Open message and Copy link. Real touches go through CDP
# Input.dispatchTouchEvent on an emulated 390px iPhone (as in
# ReactionPeopleTest).
class FilesPhoneActionsTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  SHEET = "[data-file-actions]".freeze

  def setup
    @created_objects = []
    @user = create_user("files-phone@example.com", "Pia Phone")
    @organization = create_organization("Files Phone Org")
    @channel = create_channel("clips")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @video_message = share("demo.mp4", "video/mp4", text: "The demo")
    @pdf_message = share("spec.pdf", "application/pdf", text: "The spec")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  def share(filename, content_type, text:)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("not really #{filename}"), filename: filename,
      content_type: content_type, key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: @user, channel: @channel,
      content: %(<div>#{text}</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
  end

  test "a video in Files plays in the app's player, not a new tab" do
    visit organization_files_path(@organization)
    within("[data-file-row]", text: "demo.mp4") do
      assert_no_selector "a[target='_blank']"
      click_button "demo.mp4"
    end

    assert_selector "video[data-media-player][src*='/uploads/organizations/#{@organization.id}/files/']"
    assert_equal 1, windows.size
    find("button[aria-label='Close']").click
    assert_no_selector "[data-media-player]"
  end

  test "on a phone, a long press on a file in the channel details opens its actions" do
    open_channel_on_phone
    find("button[data-channel-details]", text: "clips").click
    details = find("[data-testid='channel-details']")
    details.find("[role='tab']", text: "Files").click
    row = details.find("[data-file-row]", text: "spec.pdf")
    wait_for_slide_in(details)

    long_press(center_of(row.find("span", text: "Pia Phone", match: :first)))
    sheet = find("#{SHEET}[style*='translateY(0']")
    # Inside the dialog, or the dialog would close on a tap in it
    assert evaluate_script("!!arguments[0].closest(\"[data-testid='channel-details']\")", sheet)
    wait_for_slide_in(sheet)
    sheet.assert_text "spec.pdf"
    labels = sheet.all("button").map(&:text).reject(&:empty?)
    assert_includes [ [ "Share", "Open message", "Copy link" ], [ "Download", "Open message", "Copy link" ] ], labels
    save_screenshot_if_requested("files-phone-actions")

    tap(sheet.find("button", text: "Open message"))
    assert_current_path "#{organization_organization_channel_path(@organization, @channel)}?message=#{@pdf_message.id}"
    assert_no_selector "[data-testid='channel-details']"
    assert_no_selector SHEET
    assert_equal 1, windows.size
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The spec"
  end

  def center_of(element)
    evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def long_press((x, y))
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
  end

  # A finger tap, as a mouse click right after a long press is swallowed
  def tap(element)
    x, y = center_of(element)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  # Taps land where the buttons end up once it has slid in
  def wait_for_slide_in(element)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations({ subtree: true }).length", element).zero?
    end
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
