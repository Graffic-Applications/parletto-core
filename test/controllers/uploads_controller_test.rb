require "test_helper"

# Uploads without an assets CDN (no asset_cookie credentials, Disk storage):
# files are served by UploadsController and only to members of the organization
# (and, once embedded in a message, only to members of that message's channel).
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

  # PCORE-276
  test "an organization that requires two-factor sign-in serves its files only to members who have it" do
    log_in_as(@user)
    url = upload_attachment
    @organization.update!(require_two_factor: true)

    get url
    assert_response :not_found

    @user.start_two_factor_setup!
    @user.enable_two_factor!(ROTP::TOTP.new(@user.reload.otp_secret).now)
    get url
    assert_response :redirect
  end

  # PCORE-254: a bot's user is in no organization, but its organization sees its avatar
  test "a bot's avatar is visible to its organization only" do
    log_in_as(@user)
    post "/api/v1/bots", params: { bot: { name: "Pic bot", avatar: fixture_file_upload("avatar.png", "image/png") } },
      headers: { "Accept" => "application/json" }
    url = response.parsed_body["bot"]["photo_url"]
    assert_match %r{\A/uploads/users/\d+/photos/}, url

    get url
    assert_response :redirect
    follow_redirect!
    assert_equal file_fixture("avatar.png").binread, response.body

    log_in_as(@outsider)
    get url
    assert_response :not_found
  end

  test "an attachment in a private channel or DM is 404 for organization members outside it" do
    channel_member = create_user("uploads-channel-member@example.com", "Channel Member")
    teammate = create_user("uploads-teammate@example.com", "Teammate")
    OrganizationMembership.create!(user: channel_member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "member")
    private_channel = Channel.create!(name: "uploads-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: private_channel)
    ChannelMembership.create!(user: channel_member, channel: private_channel)
    dm = Channel.find_or_create_dm([ @user.id, channel_member.id ], @organization)

    [ private_channel, dm ].each do |channel|
      url = embedded_file_url(channel)

      log_in_as(teammate)
      get url
      assert_response :not_found, "#{channel.kind} attachment served to a non-member"

      log_in_as(channel_member)
      get url
      assert_response :redirect
      follow_redirect!
      assert_equal "secret file", response.body
    end
  end

  test "an attachment is 404 after leaving its private channel" do
    teammate = create_user("uploads-teammate@example.com", "Teammate")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "member")
    private_channel = Channel.create!(name: "uploads-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: private_channel)
    membership = ChannelMembership.create!(user: teammate, channel: private_channel)

    url = embedded_file_url(private_channel)

    log_in_as(teammate)
    get url
    assert_response :redirect

    membership.destroy!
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

  # A composer upload posted in a message of the given channel
  def embedded_file_url(channel)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("secret file"), filename: "notes.txt",
      content_type: "text/plain", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.txt")
    Message.create!(user: @user, channel: channel,
      content: %(<div>file</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    "/uploads/#{blob.key}"
  end
end
