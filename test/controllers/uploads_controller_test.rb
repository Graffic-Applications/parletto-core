require "test_helper"

# Uploads without an assets CDN (no asset_cookie credentials, Disk storage):
# files are served by UploadsController and only to members of the organization.
class UploadsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("uploads-member@example.com", "Member")
    @outsider = create_user("uploads-outsider@example.com", "Outsider")
    @organization = create_organization("Uploads Organization")
    @other_organization = Organization.create!(name: "Other Organization")
    OrganizationMembership.create!(user: @outsider, organization: @other_organization, role: "owner")
  end

  test "message attachment upload returns an app URL that members can open" do
    log_in_as(@user)
    url = upload_attachment

    assert_equal "/uploads/organizations/#{@organization.id}/files/", url[%r{\A/uploads/organizations/\d+/files/}]

    get url
    assert_response :redirect
    follow_redirect!
    assert_response :success
    assert_equal file_fixture("avatar.png").binread, response.body
    assert_equal "image/png", response.media_type
  end

  test "a user outside the organization gets 404 for an attachment" do
    log_in_as(@user)
    url = upload_attachment

    log_in_as(@outsider)
    get url
    assert_response :not_found
  end

  test "a signed-out visitor gets 404 for an attachment" do
    log_in_as(@user)
    url = upload_attachment
    delete session_path

    get url
    assert_response :not_found
  end

  test "user photo is visible to the user and to people sharing an organization only" do
    teammate = create_user("uploads-teammate@example.com", "Teammate")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "member")

    log_in_as(@user)
    post user_settings_photo_upload_path, params: { photo: fixture_file_upload("avatar.png", "image/png") }
    url = PresignedUrlService.generate_for_user_photo(user: @user.reload)[:url]
    assert_match %r{\A/uploads/users/#{@user.id}/photos/}, url

    get url
    assert_response :redirect

    log_in_as(teammate)
    get url
    assert_response :redirect
    follow_redirect!
    assert_equal file_fixture("avatar.png").binread, response.body

    log_in_as(@outsider)
    get url
    assert_response :not_found
  end

  test "organization icon is visible to members only" do
    log_in_as(@user)
    ActiveStorageUploadService.new(
      record: @organization,
      attachment_name: :icon,
      file: fixture_file_upload("avatar.png", "image/png"),
      key_prefix: "organizations/#{@organization.id}",
      key_folder: "icons"
    ).upload
    url = PresignedUrlService.generate_for_organization_icon(organization: @organization.reload)[:url]

    get url
    assert_response :redirect

    log_in_as(@outsider)
    get url
    assert_response :not_found
  end

  test "unknown keys are 404" do
    log_in_as(@user)
    get "/uploads/organizations/#{@organization.id}/files/missing.png"
    assert_response :not_found

    get "/uploads/somewhere/else.png"
    assert_response :not_found
  end

  test "asset_token is a no-op without asset_cookie credentials" do
    log_in_as(@user)
    post "/api/v1/auth/asset_token", as: :json
    assert_response :no_content
    assert_nil cookies[AssetCookieService.cookie_name]
  end

  private

  def upload_attachment
    post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
    assert_response :created
    response.parsed_body["url"]
  end
end
