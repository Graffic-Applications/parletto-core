require "test_helper"

# The PWA's Web Share Target (share_target in public/site.webmanifest) posts
# what another app shared to POST /share (PCORE-688). Files become the user's
# pending uploads in their current organization; the handoff page puts the
# items in sessionStorage and goes on to the "Share to…" screen.
class ShareTargetTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("sharer@example.com", "Sharer")
    @organization = create_organization("Share Org")
    @other_user = create_user("share-other@example.com", "Other")
    @other_organization = Organization.create!(name: "Other Share Org")
    OrganizationMembership.create!(user: @other_user, organization: @other_organization, role: "owner")
  end

  test "the manifest declares the share target" do
    get "/site.webmanifest"
    share_target = JSON.parse(response.body)["share_target"]
    assert_equal "/share", share_target["action"]
    assert_equal "POST", share_target["method"]
    assert_equal "multipart/form-data", share_target["enctype"]
    assert_equal "files", share_target.dig("params", "files", 0, "name")
  end

  test "shared files become the user's pending uploads in their organization" do
    log_in_as @user

    post share_path, params: {
      title: "Beach", text: "Look at this", url: "https://example.com/beach",
      files: [ fixture_file_upload("avatar.png", "image/png") ]
    }

    assert_response :success
    payload = handoff_payload
    assert_equal "/organizations/#{@organization.id}/share", handoff_target
    assert_equal @organization.id, payload["organization_id"]
    assert_equal "Look at this", payload["text"]
    assert_equal "https://example.com/beach", payload["url"]
    assert_equal [], payload["errors"]

    file = payload["files"].sole
    blob = ActiveStorage::Blob.find(file["blob_id"])
    assert_equal "avatar.png", file["filename"]
    assert_equal "image/png", file["content_type"]
    assert_equal blob.attachable_sgid, file["sgid"]
    assert file["url"].present?
    assert_match %r{\Aorganizations/#{@organization.id}/files/}, blob.key
    assert_equal @user.id, blob.metadata["uploaded_by_id"]
    assert_empty blob.attachments
  end

  test "the share target needs no CSRF token" do
    log_in_as @user
    with_forgery_protection do
      post share_path, params: { text: "hello" }
    end
    assert_response :success
    assert_equal "hello", handoff_payload["text"]
  end

  test "a file over 50 MB is refused, the rest kept" do
    log_in_as @user
    too_large = ->(file) { file.original_filename == "huge.png" }

    OrganizationFileUpload.stub(:too_large?, too_large) do
      assert_difference -> { ActiveStorage::Blob.count }, 1 do
        post share_path, params: { files: [
          fixture_file_upload("avatar.png", "image/png"),
          Rack::Test::UploadedFile.new(file_fixture("avatar.png"), "image/png", original_filename: "huge.png")
        ] }
      end
    end

    payload = handoff_payload
    assert_equal [ "avatar.png" ], payload["files"].map { |f| f["filename"] }
    assert_equal [ "huge.png: File size must be less than 50MB" ], payload["errors"]
  end

  test "at most 10 files are kept" do
    log_in_as @user
    files = Array.new(11) { fixture_file_upload("avatar.png", "image/png") }

    assert_difference -> { ActiveStorage::Blob.count }, 10 do
      post share_path, params: { files: files }
    end
    assert_equal 10, handoff_payload["files"].size
    assert_match "up to 10 files", handoff_payload["errors"].sole
  end

  test "signed out: the text is kept, files are not, and sign-in comes back to the share screen" do
    assert_no_difference -> { ActiveStorage::Blob.count } do
      post share_path, params: { text: "a link", files: [ fixture_file_upload("avatar.png", "image/png") ] }
    end

    assert_response :success
    assert_equal "/login", handoff_target
    assert_equal "a link", handoff_payload["text"]
    assert_equal 1, handoff_payload["dropped_files"]
    assert_empty handoff_payload["files"]

    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    assert_redirected_to share_url
    follow_redirect!
    assert_redirected_to "/organizations/#{@organization.id}/share"
  end

  test "files go to the user's own organization, never another one" do
    log_in_as @user
    post share_path, params: { files: [ fixture_file_upload("avatar.png", "image/png") ] }

    blob = ActiveStorage::Blob.find(handoff_payload["files"].sole["blob_id"])
    assert_match %r{\Aorganizations/#{@organization.id}/}, blob.key
    refute_match %r{organizations/#{@other_organization.id}/}, blob.key
  end

  test "a session pointing at an organization the user left stores nothing" do
    log_in_as @user
    OrganizationMembership.find_by!(user: @user, organization: @organization).destroy!

    assert_no_difference -> { ActiveStorage::Blob.count } do
      post share_path, params: { text: "hi", files: [ fixture_file_upload("avatar.png", "image/png") ] }
    end
    assert_equal 1, handoff_payload["dropped_files"]
  end

  test "the share screen is the React app" do
    log_in_as @user
    get "/organizations/#{@organization.id}/share"
    assert_response :success
    assert_select "#react-root"
  end

  private

  def handoff_payload
    json = response.body[/sessionStorage\.setItem\("parletto:share", JSON\.stringify\((.*)\)\);/, 1]
    assert json, "no share payload in the handoff page"
    JSON.parse(json)
  end

  def handoff_target
    JSON.parse(response.body[/location\.replace\((.*)\);/, 1])
  end

  def with_forgery_protection
    original = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    yield
  ensure
    ActionController::Base.allow_forgery_protection = original
  end
end
