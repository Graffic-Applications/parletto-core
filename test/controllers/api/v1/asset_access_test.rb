require "test_helper"

# The asset Worker asks GET /api/v1/auth/asset_access before serving
# organizations/:id/files/ and organizations/:id/icons/ from the CDN, so the
# CDN path follows the same organization and channel rules as UploadsController.
class AssetAccessTest < ActionDispatch::IntegrationTest
  SECRET = "test-asset-cookie-secret"

  def setup
    @created_objects = []
    @author = create_user("asset-access-author@example.com", "Author")
    @channel_member = create_user("asset-access-member@example.com", "Channel Member")
    @teammate = create_user("asset-access-teammate@example.com", "Teammate")
    @outsider = create_user("asset-access-outsider@example.com", "Outsider")
    @organization = Organization.create!(name: "Asset Access Organization")
    [ @author, @channel_member, @teammate ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    Organization.create!(name: "Other Organization").tap do |other|
      OrganizationMembership.create!(user: @outsider, organization: other, role: "owner")
    end

    @private_channel = Channel.create!(name: "asset-access-private", kind: :private_channel,
      organization: @organization, created_by: @author)
    ChannelMembership.create!(user: @author, channel: @private_channel)
    ChannelMembership.create!(user: @channel_member, channel: @private_channel)
  end

  test "a file in a private channel or DM is 204 for channel members and 404 for other organization members" do
    dm = Channel.find_or_create_dm([ @author.id, @channel_member.id ], @organization)

    [ @private_channel, dm ].each do |channel|
      key = embedded_file_key(channel)

      check_access(@channel_member, key)
      assert_response :no_content, "#{channel.kind} file refused to a channel member"

      check_access(@teammate, key)
      assert_response :not_found, "#{channel.kind} file allowed for a non-member"
    end
  end

  test "a file is 404 after leaving its private channel" do
    key = embedded_file_key(@private_channel)

    check_access(@channel_member, key)
    assert_response :no_content

    ChannelMembership.find_by!(user: @channel_member, channel: @private_channel).destroy!
    check_access(@channel_member, key)
    assert_response :not_found
  end

  test "a file not yet posted anywhere is 204 for any organization member" do
    check_access(@teammate, upload_file.key)
    assert_response :no_content
  end

  test "users outside the organization get 404, even with an org id forged into the token" do
    key = upload_file.key

    check_access(@outsider, key)
    assert_response :not_found

    check_access(@outsider, key, org_ids: [ @organization.id ])
    assert_response :not_found
  end

  test "an icon is 204 for organization members, channel or not, and 404 for outsiders" do
    key = upload_icon.key

    [ @author, @channel_member, @teammate ].each do |user|
      check_access(user, key)
      assert_response :no_content, "icon refused to #{user.name}"
    end

    check_access(@outsider, key)
    assert_response :not_found
    check_access(@outsider, key, org_ids: [ @organization.id ])
    assert_response :not_found
  end

  test "an icon is 404 once its user is removed from the organization, though the token still lists it" do
    key = upload_icon.key

    with_secret do
      token = AssetCookieService.issue_for_user(user: @teammate)
      assert_includes AssetCookieService.verify!(token)["org_ids"], @organization.id

      get "/api/v1/auth/asset_access", params: { key: key }, headers: bearer(token), as: :json
      assert_response :no_content

      OrganizationMembership.find_by!(user: @teammate, organization: @organization).destroy!
      get "/api/v1/auth/asset_access", params: { key: key }, headers: bearer(token), as: :json
      assert_response :not_found
    end
  end

  test "unknown files and icons, and other keys, are 404" do
    check_access(@teammate, "organizations/#{@organization.id}/files/missing.png")
    assert_response :not_found

    check_access(@teammate, "organizations/#{@organization.id}/icons/missing")
    assert_response :not_found

    check_access(@teammate, "organizations/#{@organization.id}/other/#{upload_icon.key.split("/").last}")
    assert_response :not_found

    check_access(@teammate, "users/#{@teammate.id}/photos/abc")
    assert_response :not_found
  end

  test "a missing, forged or expired token is 401" do
    key = upload_file.key

    get "/api/v1/auth/asset_access", params: { key: key }, as: :json
    assert_response :unauthorized

    with_secret do
      forged = AssetCookieService.issue_for_user(user: @teammate).sub(/\.[^.]+\z/, ".forged")
      get "/api/v1/auth/asset_access", params: { key: key }, headers: bearer(forged), as: :json
      assert_response :unauthorized

      expired = AssetCookieService.issue_for_user(user: @teammate, now: 2.days.ago)
      get "/api/v1/auth/asset_access", params: { key: key }, headers: bearer(expired), as: :json
      assert_response :unauthorized
    end
  end

  test "a signed-in browser session is not enough" do
    key = upload_file.key
    log_in_as(@teammate)

    get "/api/v1/auth/asset_access", params: { key: key }, as: :json
    assert_response :unauthorized
  end

  private

  def with_secret(&block)
    AssetCookieService.stub(:secret!, SECRET, &block)
  end

  def bearer(token)
    { "Authorization" => "Bearer #{token}" }
  end

  def check_access(user, key, org_ids: nil)
    with_secret do
      token = if org_ids
        AssetCookieService.stub(:user_organization_ids, org_ids) { AssetCookieService.issue_for_user(user: user) }
      else
        AssetCookieService.issue_for_user(user: user)
      end
      get "/api/v1/auth/asset_access", params: { key: key }, headers: bearer(token), as: :json
    end
  end

  def upload_file
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("secret file"), filename: "notes.txt",
      content_type: "text/plain", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.txt")
  end

  def upload_icon
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("icon"), filename: "icon.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/icons/#{SecureRandom.alphanumeric(28)}")
  end

  # A composer upload posted in a message of the given channel
  def embedded_file_key(channel)
    blob = upload_file
    Message.create!(user: @author, channel: channel,
      content: %(<div>file</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    blob.key
  end
end
