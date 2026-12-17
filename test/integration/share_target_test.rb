require "test_helper"

# The installed web app's share target (public/site.webmanifest) POSTs to
# /share, where the service worker keeps the items and goes on to GET /share
# (PCORE-688). The server only routes to the "Share to…" screen; the files are
# uploaded from there through the composer's CSRF-protected upload.
class ShareTargetTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("sharer@example.com", "Sharer")
    @organization = create_organization("Share Org")
  end

  test "the manifest declares the share target" do
    get "/site.webmanifest"
    share_target = JSON.parse(response.body)["share_target"]
    assert_equal "/share", share_target["action"]
    assert_equal "POST", share_target["method"]
    assert_equal "multipart/form-data", share_target["enctype"]
    assert_equal "files", share_target.dig("params", "files", 0, "name")
  end

  test "the service worker takes the share target's POST and opens the screen" do
    get "/service-worker.js"
    assert_includes response.body, "url.pathname !== SHARE_PATH"
    assert_includes response.body, 'const SHARE_PATH = "/share"'
    assert_includes response.body, "Response.redirect(new URL(SHARE_PATH, self.location.origin).href, 303)"
  end

  test "GET /share opens the screen in the current organization" do
    log_in_as @user
    get share_path
    assert_redirected_to "/organizations/#{@organization.id}/share"

    follow_redirect!
    assert_response :success
    assert_select "#react-root"
  end

  test "signed out, sign-in comes back to the share screen" do
    get share_path
    assert_redirected_to new_session_path

    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    assert_redirected_to share_url
    follow_redirect!
    assert_redirected_to "/organizations/#{@organization.id}/share"
  end

  test "a POST that gets past the service worker stores nothing and opens the screen" do
    log_in_as @user
    assert_no_difference -> { ActiveStorage::Blob.count } do
      post share_path, params: { text: "hi", files: [ fixture_file_upload("avatar.png", "image/png") ] }
    end
    assert_response :see_other
    assert_equal "/share", URI(response.location).path
  end

  test "the share POST is not an endpoint without CSRF protection" do
    log_in_as @user
    original = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    begin
      # The composer's upload, which the screen uses, still wants the token
      assert_no_difference -> { ActiveStorage::Blob.count } do
        post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
      end
      assert_not_equal 201, response.status
    ensure
      ActionController::Base.allow_forgery_protection = original
    end
    assert_not SharesController.method_defined?(:create)
  end

  test "the share screen is only for members of the organization" do
    log_in_as @user
    OrganizationMembership.find_by!(user: @user, organization: @organization).destroy!
    get "/organizations/#{@organization.id}/share"
    assert_response :redirect
  end
end
