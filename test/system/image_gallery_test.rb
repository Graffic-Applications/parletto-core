require "application_system_test_case"
require "zlib"

# PCORE-897: several photos in one message show as a grid, as in Slack: two
# side by side, and from five on 2x2 with "+N" over the fourth. Tapping a tile
# opens the viewer at that photo over all of the message's photos.
class ImageGallerySystemTest < ApplicationSystemTestCase
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("image-gallery-me@example.com", "Gale Gallery")
    @organization = create_organization("Image Gallery Org")
    @channel = create_channel("gallery")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    @pair = post_photos("Two photos", 2)
    @five = post_photos("Five photos", 5)
    log_in_as(@user)
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride") if @phone
    super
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

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    # Loaded, so no late image moves a tile
    assert_selector "[data-gallery-count] img.attachment__preview-image", count: 7 do |img|
      img.evaluate_script("this.complete && this.naturalWidth > 0")
    end
  end

  # Each tile's box, rounded: [left, top, width, height]
  def tiles(message)
    find("[data-message-id='#{message.id}'] [data-gallery-count]").evaluate_script(<<~JS)
      Array.from(this.children).map((tile) => {
        const box = tile.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height].map(Math.round);
      })
    JS
  end

  def assert_grid
    pair = tiles(@pair)
    assert_equal 2, pair.size
    # Side by side, square, 4 px apart
    assert_equal pair[0][1], pair[1][1]
    assert_equal pair[0][2], pair[0][3]
    assert_in_delta 4, pair[1][0] - (pair[0][0] + pair[0][2]), 1

    five = tiles(@five)
    shown = five.first(4)
    # 2x2
    assert_equal [ shown[0][1], shown[0][1] ], [ shown[1][1], shown[0][1] ]
    assert_equal shown[2][1], shown[3][1]
    assert_operator shown[2][1], :>, shown[0][1]
    assert_equal shown[0][0], shown[2][0]
    # The fifth only for the viewer and a screen reader
    assert_operator five[4][2], :<=, 1

    within("[data-message-id='#{@five.id}']") do
      tiles = all("[data-gallery-count] > figure", visible: :all)
      within(tiles[3]) { assert_selector ".attachment-gallery__more", text: "+1" }
      assert_selector ".attachment-gallery__more", count: 1
    end
    pair
  end

  def assert_viewer(counter, blob_index)
    within("[role='dialog']") do
      assert_selector "[data-image-viewer-counter]", text: counter
      assert_selector "img[src*='#{@five_keys[blob_index]}']"
    end
  end

  def assert_opens_tiles
    @five_keys = @five.content.body.attachables.map(&:key)
    within("[data-message-id='#{@five.id}']") { all("img.attachment__preview-image")[2].click }
    assert_viewer "3 of 5", 2
    find("body").send_keys(:escape)
    assert_no_selector "[role='dialog']"

    within("[data-message-id='#{@five.id}']") { find(".attachment-gallery__more").click }
    assert_viewer "5 of 5", 4
    find("body").send_keys(:escape)
    assert_no_selector "[role='dialog']"
  end

  test "on a desktop two photos sit side by side and five show 2x2 with +1" do
    open_channel
    pair = assert_grid
    # Capped well short of the message column
    assert_operator pair[1][0] + pair[1][2] - pair[0][0], :<=, 384
    assert_opens_tiles
  end

  test "on a phone the grid fills the message column" do
    @phone = true
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    open_channel
    pair = assert_grid
    column = find("[data-message-id='#{@pair.id}'] .prose").evaluate_script("this.getBoundingClientRect().width").round
    assert_in_delta column, pair[1][0] + pair[1][2] - pair[0][0], 1
    assert_opens_tiles
  end
end
