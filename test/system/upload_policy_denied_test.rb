require "application_system_test_case"

# A host's UploadPolicy refusing a composer upload: the attachment goes and
# the toast says the policy's reason, not a generic error (PCORE-703). The
# Android app runs the same web code.
class UploadPolicyDeniedTest < ApplicationSystemTestCase
  REASON = "Uploading files needs a paid plan.".freeze

  def setup
    @created_objects = []
    @user = create_user("upload-policy@example.com", "Upload Policy")
    @organization = create_organization("Upload Policy Org")
    @channel = create_channel("upload-policy")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("trix-editor").click
  end

  test "a refused image shows the policy's reason and stores nothing" do
    png = Base64.strict_encode64(file_fixture("avatar.png").binread)
    with_upload_policy(DenyingPolicy.new(REASON)) do
      assert_no_difference -> { ActiveStorage::Blob.count } do
        page.execute_script(<<~JS)
          const bytes = Uint8Array.from(atob("#{png}"), (c) => c.charCodeAt(0));
          const file = new File([bytes], "avatar.png", { type: "image/png" });
          document.querySelector("trix-editor").editor.insertFile(file);
        JS
        assert_text REASON
      end
    end
    assert_no_selector "trix-editor figure"
  end
end
