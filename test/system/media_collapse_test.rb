require "application_system_test_case"
require "zlib"

# PCORE-903: a reader hides a message's images for themselves, as with
# Slack's collapse chevron. On a phone it is "Hide 2 images" in the
# long-press sheet; hidden, the photos are one line, "▸ 2 images · Show",
# still hidden after a reload (localStorage), and Show brings them back. On
# a computer the chevron before the photos does it.
class MediaCollapseTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  SHEET = "[role='dialog'][aria-modal='true']".freeze
  PHOTO = "img.attachment__preview-image".freeze

  def setup
    @created_objects = []
    @user = create_user("media-collapse@example.com", "Mia Collapse")
    @organization = create_organization("Media Collapse Org")
    @channel = create_channel("photos")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @photos = post_photos("Two photos", 2)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a phone, Hide 2 images in the long-press sheet folds them to one line, kept after a reload" do
    open_channel_on_phone

    open_sheet(text_of(@photos))
    tap(find(SHEET).find("button", text: "Hide 2 images"))
    assert_no_selector SHEET

    within(message_selector(@photos)) do
      assert_no_selector PHOTO
      assert_selector "[data-media-toggle='collapsed'] button[aria-expanded='false']", text: /2 images\s*·\s*Show/
      assert_text "Two photos"
    end

    visit current_path
    assert_text "Two photos"
    within(message_selector(@photos)) do
      assert_selector "[data-media-toggle='collapsed']", text: /2 images\s*·\s*Show/
      assert_no_selector PHOTO
    end

    open_sheet(text_of(@photos))
    tap(find(SHEET).find("button", text: "Show 2 images"))
    assert_no_selector SHEET
    within(message_selector(@photos)) do
      assert_selector PHOTO, count: 2
      assert_no_selector "[data-media-toggle='collapsed']"
    end
  end

  test "on a computer, the chevron before the photos hides and shows them" do
    visit organization_organization_channel_path(@organization, @channel)
    find(message_selector(@photos)).hover
    within(message_selector(@photos)) do
      assert_selector PHOTO, count: 2
      find("[data-media-toggle='expanded'] button[aria-expanded='true']", text: "2 images").click
      assert_no_selector PHOTO
      find("[data-media-toggle='collapsed'] button", text: /2 images\s*·\s*Show/).click
      assert_selector PHOTO, count: 2
    end
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  # The message as the composer sends it: Trix wraps consecutive photos in
  # an attachment-gallery div
  def post_photos(text, count)
    blobs = (1..count).map do |n|
      ActiveStorage::Blob.create_and_upload!(io: StringIO.new(png(80 + n * 10, 60)), filename: "#{text.parameterize}-#{n}.png",
        content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    end
    attachments = blobs.map do |blob|
      %(<action-text-attachment sgid="#{blob.attachable_sgid}" content-type="image/png" filename="#{blob.filename}" ) +
        %(filesize="#{blob.byte_size}" url="/uploads/#{blob.key}" presentation="gallery"></action-text-attachment>)
    end
    Message.create!(user: @user, channel: @channel,
      content: %(<div>#{text}</div><div class="attachment-gallery attachment-gallery--#{count}">#{attachments.join}</div>))
  end

  # A plain grey PNG
  def png(width, height)
    chunk = ->(type, data) { [ data.bytesize ].pack("N") + type + data + [ Zlib.crc32(type + data) ].pack("N") }
    rows = ("\x00" + "\x80" * width) * height
    "\x89PNG\r\n\x1a\n".b +
      chunk.call("IHDR", [ width, height, 8, 0, 0, 0, 0 ].pack("NNCCCCC")) +
      chunk.call("IDAT", Zlib::Deflate.deflate(rows.b)) +
      chunk.call("IEND", "")
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Two photos"
  end

  def message_selector(message)
    "article[data-message-id='#{message.id}']"
  end

  # A point on the message's first line of text, once the channel has
  # finished sliding in (see MessageLongPressSheetTest#settled_point)
  def text_of(message)
    settled_point do
      evaluate_script(<<~JS)
        (() => {
          const prose = document.querySelector("#{message_selector(message)} .prose");
          const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && node.textContent.trim() === "") node = walker.nextNode();
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, 2);
          const rect = range.getBoundingClientRect();
          return [rect.left + rect.width / 2, rect.top + rect.height / 2];
        })()
      JS
    end
  end

  def settled_point
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        at_rest = evaluate_script("getComputedStyle(document.querySelector('main')).transform") == "none"
        current = at_rest ? yield : nil
        return current if current && current == previous

        previous = current
        sleep 0.1
      end
    end
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def tap(element)
    execute_script("arguments[0].scrollIntoView({ block: 'nearest' })", element)
    x, y = evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  # The finger stays down until the sheet is up (see
  # MessageLongPressSheetTest#open_sheet)
  def open_sheet((x, y))
    touch("touchStart", x, y)
    begin
      sheet = find("#{SHEET}[style*='translateY(0']")
    ensure
      touch("touchEnd", x, y)
    end
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
  end
end
