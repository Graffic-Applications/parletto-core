require "application_system_test_case"

# Picking a profile photo in Settings → About Me opens a dialog to frame it,
# as Slack's "adjust the framing". Save uploads the framed square, Cancel
# uploads nothing.
class ProfilePhotoCropTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("photo-crop@example.com", "Petra Photo")
  end

  test "a wide photo is framed, saved as a square and shown" do
    log_in_as(@user)
    visit user_settings_about_path
    attach_file "photo-upload", file_fixture("wide_photo.png").to_s, make_visible: true

    within "[role=dialog]" do
      assert_text "Adjust your photo"
      frame = find("[data-testid=photo-crop-frame]")
      assert_selector "[data-testid=photo-crop-frame] canvas[style*='width: 160%']"
      frame.send_keys "+"
      assert_no_selector "[data-testid=photo-crop-frame] canvas[style*='width: 160%']"
      left = frame.find("canvas").style("left")["left"]
      page.driver.browser.action.drag_and_drop_by(frame.native, -40, 0).perform
      assert_operator frame.find("canvas").style("left")["left"].to_f, :<, left.to_f
      click_button "Save"
    end

    assert_no_selector "[role=dialog]"
    # The local preview is a data: URL until the upload answers with the stored one
    assert_selector "img[alt='Profile photo']:not([src^='data:'])"
    width, height = png_size(@user.reload.photo.download)
    assert_equal width, height, "the stored photo is square"
    # The 200 px shorter side, zoomed in by 1.1: never upscaled
    assert_equal 182, width
    assert_equal "image/png", @user.photo.content_type
  end

  test "Cancel and Escape upload nothing" do
    log_in_as(@user)
    visit user_settings_about_path

    attach_file "photo-upload", file_fixture("wide_photo.png").to_s, make_visible: true
    within("[role=dialog]") { click_button "Cancel" }
    assert_no_selector "[role=dialog]"

    # The same file again opens it again
    attach_file "photo-upload", file_fixture("wide_photo.png").to_s, make_visible: true
    find("[data-testid=photo-crop-frame]").send_keys :escape
    assert_no_selector "[role=dialog]"

    assert_no_selector "img[alt='Profile photo']"
    assert_not @user.reload.photo.attached?
  end

  private

  def png_size(bytes)
    assert_equal "\x89PNG".b, bytes[0, 4].b
    bytes[16, 8].unpack("NN")
  end
end
