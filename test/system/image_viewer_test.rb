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
end
