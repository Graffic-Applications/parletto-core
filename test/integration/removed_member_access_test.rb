require "test_helper"

# PCORE-133: once an owner removes someone from the organization, or someone
# leaves a private channel, that person's very next request is refused. The
# removed user keeps their browser session (and their channel memberships rows
# for the organization), so every check has to look at the organization
# membership again rather than trust anything set up before the removal.
class RemovedMemberAccessTest < ActionDispatch::IntegrationTest
  SECRET = "test-asset-cookie-secret"

  def setup
    @created_objects = []
    @user = create_user("removed-owner@example.com", "Removed Owner")
    @removed = create_user("removed-member@example.com", "Removed Member")
    @organization = create_organization("Removed Org")
    OrganizationMembership.create!(user: @removed, organization: @organization, role: "member")

    # The removed user stays in another organization, so the session falls
    # back to it instead of having no organization at all
    @home = Organization.create!(name: "Removed Home Org")
    OrganizationMembership.create!(user: @removed, organization: @home, role: "owner")

    @general = @organization.channels.find_by!(name: "General")
    @private_channel = Channel.create!(name: "removed-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @removed, channel: @private_channel)
    @dm = Channel.find_or_create_dm([ @user.id, @removed.id ], @organization)

    @messages = [ @general, @private_channel, @dm ].to_h do |channel|
      root = Message.create!(user: @user, channel: channel, content: "<div>secret for Removed Member</div>")
      Mention.create!(message: root, user: @removed)
      Message.create!(user: @user, channel: channel, thread_root: root, content: "<div>secret reply</div>")
      [ channel, root ]
    end
    @file = upload_file
    Message.create!(user: @user, channel: @private_channel,
      content: %(<div>secret file</div><action-text-attachment sgid="#{@file.attachable_sgid}"></action-text-attachment>))
    @pending_file = upload_file
  end

  def upload_file
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("secret file"), filename: "notes.txt",
      content_type: "text/plain", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.txt")
  end

  # The owner removes the member from their own browser session, so the
  # removed user's session in the test stays open
  def remove_from_organization
    owner = open_session
    owner.post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    owner.delete "/api/v1/organizations/#{@organization.id}/members/#{@removed.id}", as: :json
    assert_equal 200, owner.response.status
    assert_not @removed.member_of?(@organization)
  end

  # Every channel-scoped read the client makes, for each channel
  def channel_reads(channel, root)
    base = "/api/v1/channels/#{channel.id}"
    [
      base,
      "#{base}/members",
      "#{base}/messages",
      "#{base}/messages?around=#{root.id}",
      "#{base}/messages/#{root.id}",
      "#{base}/messages/#{root.id}/thread",
      "#{base}/messages/#{root.id}/edit_history"
    ]
  end

  def assert_refused(path, method: :get, params: nil, statuses: [ 403, 404 ])
    send(method, path, params: params, as: :json)
    assert_includes statuses, response.status, "#{method.upcase} #{path} answered #{response.status}"
    assert_not_includes response.body, "secret", "#{method.upcase} #{path} leaked content"
  end

  def check_asset_access(token, key)
    get "/api/v1/auth/asset_access", params: { key: key }, headers: { "Authorization" => "Bearer #{token}" }, as: :json
  end

  test "a member's open session loses the organization's channels, messages and threads at once" do
    log_in_as @removed
    # The session was set up while still a member and looked at the organization
    patch "/api/v1/organizations/#{@organization.id}/switch", as: :json
    get "/api/v1/channels/#{@private_channel.id}/messages", as: :json
    assert_response :success
    assert_includes response.body, "secret"

    remove_from_organization

    @messages.each do |channel, root|
      channel_reads(channel, root).each { |path| assert_refused(path) }
      assert_refused("/api/v1/channels/#{channel.id}/messages", method: :post,
        params: { message: { content: "still here?" } })
      assert_refused("/api/v1/channels/#{channel.id}/messages/#{root.id}/replies", method: :post,
        params: { message: { content: "still here?" } })
      assert_refused("/api/v1/channels/#{channel.id}/messages/#{root.id}/reactions", method: :post,
        params: { emoji: "👍" })
    end
    assert_refused("/api/v1/channels/#{@general.id}/join", method: :post)
    assert_refused("/api/v1/organizations/#{@organization.id}")
    assert_refused("/api/v1/organizations/#{@organization.id}/members")
    assert_equal 0, @organization.channels.joins(:messages).where(messages: { user_id: @removed.id }).count
  end

  test "search, mentions, dashboard and channel lists drop the organization after removal" do
    log_in_as @removed
    patch "/api/v1/organizations/#{@organization.id}/switch", as: :json
    remove_from_organization

    get "/api/v1/messages/search?q=secret", as: :json
    assert_response :success
    assert_empty response.parsed_body["messages"]

    [
      "/api/v1/mentions",
      "/api/v1/dashboard",
      "/api/v1/channels",
      "/api/v1/channels/direct_messages",
      "/api/v1/channels/search?q=removed",
      "/api/v1/organizations"
    ].each do |path|
      get path, as: :json
      assert_response :success, path
      assert_not_includes response.body, "secret", "#{path} leaked content"
      assert_not_includes response.body, "removed-private", "#{path} leaked a channel"
      assert_not_includes response.body, %("id":#{@organization.id},"name":"Removed Org"), "#{path} leaked the organization"
    end
  end

  test "a user left with no organization gets no content either" do
    @home.destroy!
    log_in_as @removed
    remove_from_organization

    # 422 is "set up an organization to continue"
    [ "/api/v1/messages/search?q=hello", "/api/v1/mentions", "/api/v1/dashboard" ].each do |path|
      assert_refused(path, statuses: [ 403, 404, 422 ])
    end
    @messages.each do |channel, root|
      channel_reads(channel, root).each { |path| assert_refused(path, statuses: [ 403, 404, 422 ]) }
    end
  end

  test "uploads stop at once after removal from the organization" do
    log_in_as @removed
    get "/uploads/#{@file.key}"
    assert_response :redirect
    get "/uploads/#{@pending_file.key}"
    assert_response :redirect

    remove_from_organization

    [ @file, @pending_file ].each do |blob|
      get "/uploads/#{blob.key}"
      assert_response :not_found
      get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
      assert_includes [ 403, 404 ], response.status
    end
  end

  test "the asset worker's access check refuses a cookie issued before removal" do
    AssetCookieService.stub(:secret!, SECRET) do
      token = AssetCookieService.issue_for_user(user: @removed)
      assert_includes AssetCookieService.verify!(token)["org_ids"], @organization.id

      check_asset_access(token, @file.key)
      assert_response :no_content
      check_asset_access(token, @pending_file.key)
      assert_response :no_content

      remove_from_organization

      # The cookie still lists the organization until it expires; the app,
      # which the Worker asks for every file, no longer agrees
      check_asset_access(token, @file.key)
      assert_response :not_found
      check_asset_access(token, @pending_file.key)
      assert_response :not_found
    end
  end

  test "a fresh asset cookie no longer lists the organization" do
    remove_from_organization

    AssetCookieService.stub(:secret!, SECRET) do
      token = AssetCookieService.issue_for_user(user: @removed)
      assert_not_includes AssetCookieService.verify!(token)["org_ids"], @organization.id
    end
  end

  test "leaving a private channel cuts its messages, threads, search and files at once" do
    log_in_as @removed
    get "/uploads/#{@file.key}"
    assert_response :redirect

    delete "/api/v1/channels/#{@private_channel.id}/leave", as: :json
    assert_response :success

    channel_reads(@private_channel, @messages[@private_channel]).each { |path| assert_refused(path) }
    get "/uploads/#{@file.key}"
    assert_response :not_found

    get "/api/v1/messages/search?q=secret", as: :json
    assert_response :success
    assert_not_includes response.parsed_body["messages"].map { |m| m.dig("channel", "id") }, @private_channel.id

    get "/api/v1/mentions", as: :json
    assert_not_includes response.parsed_body["mentions"].map { |m| m["channel_id"] }, @private_channel.id

    AssetCookieService.stub(:secret!, SECRET) do
      check_asset_access(AssetCookieService.issue_for_user(user: @removed), @file.key)
      assert_response :not_found
    end
  end
end
