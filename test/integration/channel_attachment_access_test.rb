require "test_helper"

# PCORE-608: whoever can read a message's channel can open the files in it,
# through every way a file is fetched: /uploads (the attachment link), the
# files download endpoint and the asset Worker's access check. Members of the
# channel or DM, including people who joined after the file was posted, and
# for a public channel anyone in the organization who isn't a guest (they can
# preview it). Everyone else gets 404: non-members of a private channel or
# DM, guests outside a public channel, other organizations, signed-out users.
class ChannelAttachmentAccessTest < ActionDispatch::IntegrationTest
  SECRET = "test-asset-cookie-secret"

  def setup
    @created_objects = []
    @user = create_user("attach-uploader@example.com", "Uploader")
    @member = create_user("attach-member@example.com", "Member")
    @late_joiner = create_user("attach-late@example.com", "Late Joiner")
    @teammate = create_user("attach-teammate@example.com", "Teammate")
    @guest = create_user("attach-guest@example.com", "Guest")
    @outsider = create_user("attach-outsider@example.com", "Outsider")
    @organization = create_organization("Attachment Access Org")
    [ @member, @late_joiner, @teammate ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    Organization.create!(name: "Attachment Other Org").tap do |other|
      OrganizationMembership.create!(user: @outsider, organization: other, role: "owner")
    end

    @public_channel = Channel.create!(name: "attach-public", kind: :public_channel,
      organization: @organization, created_by: @user)
    @private_channel = Channel.create!(name: "attach-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @public_channel, @private_channel ].each do |channel|
      [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: channel) }
    end
    @dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    @group_dm = Channel.find_or_create_dm([ @user.id, @member.id, @late_joiner.id ], @organization)
  end

  test "the uploader, other members and late joiners can open a document in a public channel" do
    key = posted_file_key(@public_channel)
    ChannelMembership.create!(user: @late_joiner, channel: @public_channel)

    [ @user, @member, @late_joiner ].each { |user| assert_readable(user, key) }
  end

  test "a public channel's document opens for anyone in the organization who can preview the channel" do
    key = posted_file_key(@public_channel)

    assert_readable(@teammate, key)
    assert_not ChannelMembership.exists?(user: @teammate, channel: @public_channel)
  end

  test "a guest outside a public channel can't open its document" do
    assert_unreadable(@guest, posted_file_key(@public_channel))
  end

  test "a private channel's document opens for its members, including late joiners, and is 404 for the rest of the organization" do
    key = posted_file_key(@private_channel)
    assert_unreadable(@late_joiner, key)

    ChannelMembership.create!(user: @late_joiner, channel: @private_channel)
    [ @user, @member, @late_joiner ].each { |user| assert_readable(user, key) }
    [ @teammate, @guest ].each { |user| assert_unreadable(user, key) }
  end

  test "a DM's or group DM's document opens for its members only" do
    dm_key = posted_file_key(@dm)
    [ @user, @member ].each { |user| assert_readable(user, dm_key) }
    [ @late_joiner, @teammate ].each { |user| assert_unreadable(user, dm_key) }

    group_key = posted_file_key(@group_dm)
    [ @user, @member, @late_joiner ].each { |user| assert_readable(user, group_key) }
    assert_unreadable(@teammate, group_key)
  end

  test "a document posted in a thread reply opens like one in the channel" do
    root = Message.create!(user: @user, channel: @private_channel, content: "<div>root</div>")
    key = posted_file_key(@private_channel, thread_root: root)

    assert_readable(@member, key)
    assert_unreadable(@teammate, key)
  end

  test "another organization's users get 404 for a public channel's document" do
    key = posted_file_key(@public_channel)

    assert_unreadable(@outsider, key)
    # Even when asking under the file's organization, which they aren't in
    log_in_as(@outsider)
    get "/organizations/#{@organization.id}/files/download", params: { key: key }, as: :json
    assert_response :not_found
  end

  test "a signed-out visitor gets 404 for a public channel's document" do
    key = posted_file_key(@public_channel)

    get "/uploads/#{key}"
    assert_response :not_found
    get "/organizations/#{@organization.id}/files/download", params: { key: key }, as: :json
    assert_response :unauthorized
    get "/api/v1/auth/asset_access", params: { key: key }, as: :json
    assert_response :unauthorized
  end

  test "a document left only in a deleted message is 404 even for channel members" do
    key = posted_file_key(@public_channel)
    @posted.update!(deleted_at: Time.current)

    [ @user, @member, @teammate ].each { |user| assert_unreadable(user, key) }
  end

  private

  def assert_readable(user, key)
    log_in_as(user)
    get "/uploads/#{key}"
    assert_response :redirect, "/uploads refused #{user.name}"
    follow_redirect!
    assert_equal "%PDF-1.4 secret", response.body, "/uploads served #{user.name} the wrong file"

    get "/organizations/#{@organization.id}/files/download", params: { key: key }, as: :json
    assert_response :ok, "files#download refused #{user.name}"

    check_asset_access(user, key)
    assert_response :no_content, "asset_access refused #{user.name}"
  end

  def assert_unreadable(user, key)
    log_in_as(user)
    get "/uploads/#{key}"
    assert_response :not_found, "/uploads served #{user.name}"

    if user.organizations.exists?(@organization.id)
      get "/organizations/#{@organization.id}/files/download", params: { key: key }, as: :json
      assert_response :not_found, "files#download served #{user.name}"
    end

    check_asset_access(user, key)
    assert_response :not_found, "asset_access allowed #{user.name}"
  end

  # The Worker forwards the user's parletto_assets cookie as a Bearer token
  def check_asset_access(user, key)
    AssetCookieService.stub(:secret!, SECRET) do
      token = AssetCookieService.issue_for_user(user: user)
      get "/api/v1/auth/asset_access", params: { key: key }, headers: { "Authorization" => "Bearer #{token}" }, as: :json
    end
  end

  # A document from the composer, posted by the uploader in the channel
  def posted_file_key(channel, thread_root: nil)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("%PDF-1.4 secret"), filename: "plan.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    @posted = Message.create!(user: @user, channel: channel, thread_root: thread_root,
      content: %(<div>plan</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    blob.key
  end
end
