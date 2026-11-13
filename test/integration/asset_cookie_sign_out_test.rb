require "test_helper"

# The parletto_assets cookie lets the assets CDN serve a user's files. Logout
# and account deletion delete it, and a copy kept from before stops working
# for files, as does one kept after leaving or being removed from an
# organization.
class AssetCookieSignOutTest < ActionDispatch::IntegrationTest
  SECRET = "test-asset-cookie-secret"
  DOMAIN = "example.com"

  def setup
    @created_objects = []
    @user = create_user("asset-cookie-sign-out@example.com", "Signing Out")
    @owner = create_user("asset-cookie-owner@example.com", "Owner")
    @organization = Organization.create!(name: "Asset Cookie Organization")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
    @file = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("secret file"), filename: "notes.txt",
      content_type: "text/plain", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.txt")
  end

  test "logout deletes the cookie and a kept copy no longer reads files" do
    with_asset_cookies do
      log_in_as @user
      token = issue_asset_cookie
      check_asset_access(token)
      assert_response :no_content

      delete session_path
      assert_asset_cookie_deleted

      check_asset_access(token)
      assert_response :unauthorized
    end
  end

  test "deleting the account deletes the cookie and a kept copy no longer reads files" do
    with_asset_cookies do
      log_in_as @user
      token = issue_asset_cookie

      delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json
      assert_response :success
      assert_asset_cookie_deleted

      check_asset_access(token)
      assert_response :unauthorized
    end
  end

  test "signing out another session stops the cookie issued in it" do
    with_asset_cookies do
      log_in_as @user
      token = issue_asset_cookie

      other = open_session
      other.post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
      other.delete "/api/v1/sessions", as: :json
      assert_equal 200, other.response.status

      check_asset_access(token)
      assert_response :unauthorized
    end
  end

  test "leaving or being removed from the organization stops the cookie for its files" do
    with_asset_cookies do
      log_in_as @user
      token = issue_asset_cookie
      delete "/api/v1/organizations/#{@organization.id}/leave", as: :json
      assert_response :success
      check_asset_access(token)
      assert_response :not_found

      OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
      token = issue_asset_cookie
      check_asset_access(token)
      assert_response :no_content

      owner = open_session
      owner.post session_path, params: { session: { email: @owner.email, password: "parletto-demo-42" } }
      owner.delete "/api/v1/organizations/#{@organization.id}/members/#{@user.id}", as: :json
      assert_equal 200, owner.response.status
      check_asset_access(token)
      assert_response :not_found
    end
  end

  test "a token issued before tokens named their session works until it expires" do
    with_asset_cookies do
      check_asset_access(AssetCookieService.issue_for_user(user: @user))
      assert_response :no_content
    end
  end

  private

  def with_asset_cookies(&block)
    AssetCookieService.stub(:configured?, true) do
      AssetCookieService.stub(:secret!, SECRET) do
        AssetCookieService.stub(:cookie_domain, DOMAIN, &block)
      end
    end
  end

  def set_cookie_lines
    Array(response.headers["Set-Cookie"]).flat_map { |header| header.split("\n") }
  end

  def issue_asset_cookie
    post "/api/v1/auth/asset_token", as: :json
    assert_response :success
    line = set_cookie_lines.find { |cookie| cookie.start_with?("#{AssetCookieService.cookie_name}=") }
    assert line, "no #{AssetCookieService.cookie_name} cookie was set"
    line[/\A[^=]+=([^;]*)/, 1]
  end

  def assert_asset_cookie_deleted
    line = set_cookie_lines.find { |cookie| cookie.start_with?("#{AssetCookieService.cookie_name}=") }
    assert line, "the response doesn't touch the #{AssetCookieService.cookie_name} cookie"
    assert_match(/\A#{AssetCookieService.cookie_name}=;/, line)
    assert_match(/domain=#{Regexp.escape(DOMAIN)}/i, line)
    assert_match(/expires=Thu, 01 Jan 1970|max-age=0/i, line)
  end

  def check_asset_access(token)
    get "/api/v1/auth/asset_access", params: { key: @file.key }, headers: { "Authorization" => "Bearer #{token}" }, as: :json
  end
end
