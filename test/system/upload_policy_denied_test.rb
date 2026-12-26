require "application_system_test_case"

# A host's UploadPolicy refusing a composer upload: the attachment goes and
# the policy's reason stays next to the composer until dismissed, not in a
# toast that is gone before it is read on a phone (PCORE-703, PCORE-722). The
# Android app runs the same web code.
class UploadPolicyDeniedTest < ApplicationSystemTestCase
  REASON = "Uploading files needs a paid plan. The organization's owner can choose a plan on parletto.com.".freeze
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("upload-policy@example.com", "Upload Policy")
    @organization = create_organization("Upload Policy Org")
    @channel = create_channel("upload-policy")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
  end

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    # The channel slides in on a phone
    assert_selector "main", style: { transform: "none" }
    find("trix-editor").click
  end

  def insert_image
    png = Base64.strict_encode64(file_fixture("avatar.png").binread)
    page.execute_script(<<~JS)
      const bytes = Uint8Array.from(atob("#{png}"), (c) => c.charCodeAt(0));
      const file = new File([bytes], "avatar.png", { type: "image/png" });
      document.querySelector("trix-editor").editor.insertFile(file);
    JS
  end

  test "a refused image shows the policy's reason in the composer and stores nothing" do
    open_channel
    with_upload_policy(DenyingPolicy.new(REASON)) do
      assert_no_difference -> { ActiveStorage::Blob.count } do
        insert_image
        assert_selector "[data-policy-notice][role=status]", text: REASON
      end
    end
    assert_no_selector "trix-editor figure"
    assert_no_selector "[data-sonner-toast]"

    find("[data-policy-notice] button[aria-label='Dismiss']").click
    assert_no_selector "[data-policy-notice]"
  end

  test "on an iPhone-width screen the reason wraps inside the composer" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    open_channel
    with_upload_policy(DenyingPolicy.new(REASON)) do
      insert_image
      assert_selector "[data-policy-notice]", text: REASON
    end

    left, right, height, editor_left, editor_right = page.evaluate_script(<<~JS)
      (() => {
        const notice = document.querySelector("[data-policy-notice]").getBoundingClientRect();
        const editor = document.querySelector("trix-editor").getBoundingClientRect();
        return [notice.left, notice.right, notice.height, editor.left, editor.right];
      })()
    JS
    assert_operator left, :>=, editor_left - 1
    assert_operator right, :<=, [ editor_right, IPHONE_WIDTH ].min + 1
    # Two sentences wrap onto several lines rather than being cut off
    assert_operator height, :>, 40
    take_screenshot if ENV["SCREENSHOT"]
  end
end
