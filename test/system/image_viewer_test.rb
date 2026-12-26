require "application_system_test_case"
require "zlib"

# PCORE-721: tapping an image opens a viewer over all the message's images,
# at the one tapped, with an "n of m" counter; the arrow keys and the
# chevrons move between them.
class ImageViewerSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("image-viewer-me@example.com", "Vera Viewer")
    @organization = create_organization("Image Viewer Org")
    @channel = create_channel("photos")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    @blobs = %w[first second third].map do |name|
      ActiveStorage::Blob.create_and_upload!(io: StringIO.new(png(80, 60)), filename: "#{name}.png",
        content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    end
    Message.create!(user: @user, channel: @channel,
      content: "<div>Three photos</div>" +
        @blobs.map { |blob|
          %(<action-text-attachment sgid="#{blob.attachable_sgid}" content-type="image/png" ) +
            %(filename="#{blob.filename}" filesize="#{blob.byte_size}" url="/uploads/#{blob.key}"></action-text-attachment>)
        }.join)
    log_in_as(@user)
  end

  # A plain grey PNG big enough to click
  def png(width, height)
    chunk = ->(type, data) { [ data.bytesize ].pack("N") + type + data + [ Zlib.crc32(type + data) ].pack("N") }
    rows = ("\x00" + "\x80" * width) * height
    "\x89PNG\r\n\x1a\n".b +
      chunk.call("IHDR", [ width, height, 8, 0, 0, 0, 0 ].pack("NNCCCCC")) +
      chunk.call("IDAT", Zlib::Deflate.deflate(rows.b)) +
      chunk.call("IEND", "")
  end

  def viewer
    find("[role='dialog']")
  end

  def assert_showing(index, counter)
    within(viewer) do
      assert_selector "[data-image-viewer-counter]", text: counter
      assert_selector "img[src='#{@sources[index]}']"
      assert_selector "a[aria-label='Download image'][href*='#{@blobs[index].key}']"
    end
  end

  test "opening the second of three images and moving to the third" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "img.attachment__preview-image", count: 3
    @sources = all("img.attachment__preview-image").map { |img| img[:src] }
    assert_equal 3, @sources.uniq.size

    all("img.attachment__preview-image")[1].click
    assert_showing 1, "2 of 3"
    # A click on the image itself (not beside it) leaves the viewer open
    within(viewer) { find("img").click }
    assert_showing 1, "2 of 3"

    find("body").send_keys(:arrow_right)
    assert_showing 2, "3 of 3"
    # At the last image the next chevron is hidden, still in place
    within(viewer) { assert_selector "button[aria-label='Next image']", visible: :hidden }

    within(viewer) { find("button[aria-label='Previous image']").click }
    assert_showing 1, "2 of 3"

    within(viewer) { find("button[aria-label='Close']").click }
    assert_no_selector "[role='dialog']"
  end

  IPHONE_WIDTH = 390

  def teardown
    if @share_script
      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @share_script)
      page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
      page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    end
    super
  end

  # PCORE-762: on a phone the viewer is solid black, and Share hands the
  # image itself to the system sheet (Save to Photos). navigator.share is a
  # recorder here: the real one opens a sheet the test can't close.
  test "on a phone the viewer is full-bleed black and Share hands over the image file" do
    @share_script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__shared = [];
      Object.defineProperty(navigator, "canShare", { configurable: true,
        value: (data) => !!(data && data.files && data.files.length) });
      Object.defineProperty(navigator, "share", { configurable: true,
        value: async (data) => { window.__shared.push(data.files.map((f) => [f.name, f.type, f.size])); } });
    JS
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    # PCORE-784: all three in the DOM and loaded, so [1] exists and no
    # late-loading image shifts the layout under the click
    assert_selector "img.attachment__preview-image", count: 3 do |img|
      img.evaluate_script("this.complete && this.naturalWidth > 0")
    end
    all("img.attachment__preview-image")[1].click

    within(viewer) do
      assert_selector "[data-image-viewer-counter]", text: "2 of 3"
      assert_equal "rgba(0, 0, 0, 1)", page.find(:xpath, ".").native.css_value("background-color")
      # No white card around the image
      assert_equal "rgba(0, 0, 0, 0)", find("[data-image-viewer-card]").native.css_value("background-color")
      assert_no_selector "a[aria-label='Download image']"
      find("button[aria-label='Share image']").click
    end

    assert_equal [ [ [ "second.png", "image/png", @blobs[1].byte_size ] ] ], wait_for_shared
    # Sharing leaves the viewer open
    assert_selector "[data-image-viewer-counter]", text: "2 of 3"
  end

  def wait_for_shared
    deadline = Time.current + Capybara.default_max_wait_time
    shared = []
    while Time.current < deadline
      shared = page.evaluate_script("window.__shared")
      break if shared.any?
      sleep 0.05
    end
    shared
  end
end
