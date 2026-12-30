require "test_helper"

# The current organization belongs to a browser session, and each tab's own
# organization comes from its URL in the X-Parletto-Organization-Id header,
# so switching in one tab or device doesn't move the others (PCORE-610). A
# channel id from another of the user's organizations goes there once.
class TabOrganizationTest < ActionDispatch::IntegrationTest
  HEADER = "X-Parletto-Organization-Id".freeze

  def setup
    @created_objects = []
    @user = create_user("tabs-owner@example.com", "Tabs Owner")
    @org_a = create_organization("Tabs Org A")
    @org_b = create_organization("Tabs Org B")
    @channel_a = Channel.create!(name: "a-only", organization: @org_a, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_a)
    @channel_b = Channel.create!(name: "b-only", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_b)
  end

  test "two sessions of one user switch organizations independently" do
    phone = sign_in_session
    laptop = sign_in_session

    phone.patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json
    laptop.patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json
    phone.patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json

    phone.get "/api/v1/organizations", as: :json
    assert_equal @org_a.id, phone.response.parsed_body["current_organization_id"]
    laptop.get "/api/v1/organizations", as: :json
    assert_equal @org_b.id, laptop.response.parsed_body["current_organization_id"]

    phone.get "/api/v1/channels/#{@channel_a.id}", as: :json
    assert_equal 200, phone.response.status
    laptop.get "/api/v1/channels/#{@channel_b.id}", as: :json
    assert_equal 200, laptop.response.status
  end

  # The Android app opened offline from the page its service worker kept,
  # after a cold start dropped the session cookie: its first requests back
  # online carry only the header, before any page load sets the session
  # (PCORE-892)
  test "a tab's header answers when the session has no organization yet" do
    log_in_as @user
    # The app's process died: the Rails session cookie had no expiry and is
    # gone, the sign-in's session_id cookie stays
    cookies.delete("_chat_app_session")

    get "/api/v1/channels/#{@channel_a.id}/messages", as: :json, headers: { HEADER => @org_a.id.to_s }
    assert_response :success

    get "/api/v1/channels", as: :json, headers: { HEADER => @org_b.id.to_s }
    assert_response :success
    assert_includes response.body, "b-only"
    assert_not_includes response.body, "a-only"
  end

  test "a tab's header keeps its organization after another tab of the browser switched" do
    log_in_as @user
    # Tab 1 opened org A, then tab 2 opened org B: the shared session is on B
    patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json

    get "/api/v1/channels/#{@channel_a.id}", as: :json, headers: { HEADER => @org_a.id.to_s }
    assert_response :success
    assert_equal "a-only", response.parsed_body.dig("channel", "name")

    get "/api/v1/channels/#{@channel_a.id}/messages", as: :json, headers: { HEADER => @org_a.id.to_s }
    assert_response :success

    get "/api/v1/channels", as: :json, headers: { HEADER => @org_a.id.to_s }
    assert_response :success
    assert_includes response.body, "a-only"
    assert_not_includes response.body, "b-only"

    # The header is only for that request: tab 2 and new tabs stay on B
    get "/api/v1/organizations", as: :json
    assert_equal @org_b.id, response.parsed_body["current_organization_id"]
    assert_equal @org_b.id, @user.reload.last_organization_id
  end

  test "a header for an organization the user is not in is ignored" do
    other_owner = create_user("tabs-stranger@example.com", "Tabs Stranger")
    stranger_org = Organization.create!(name: "Tabs Stranger Org")
    @created_objects << stranger_org
    OrganizationMembership.create!(user: other_owner, organization: stranger_org, role: "owner")
    log_in_as @user
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json

    get "/api/v1/channels", as: :json, headers: { HEADER => stranger_org.id.to_s }

    assert_response :success
    assert_includes response.body, "b-only"
  end

  test "a channel page under the wrong organization redirects once to the channel's own" do
    log_in_as @user

    get "/organizations/#{@org_b.id}/channels/#{@channel_a.id}?m=12"
    assert_redirected_to "/organizations/#{@org_a.id}/channels/#{@channel_a.id}?m=12"
    follow_redirect!
    assert_response :success
    assert_select "div#react-root"

    get "/organizations/#{@org_b.id}/channels/#{@channel_a.id}/threads/99"
    assert_redirected_to "/organizations/#{@org_a.id}/channels/#{@channel_a.id}/threads/99"

    # No organization in the URL, the session on B
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json
    get "/channels/#{@channel_a.id}"
    assert_redirected_to "/organizations/#{@org_a.id}/channels/#{@channel_a.id}"
  end

  test "the channel API 404 names the channel's own organization" do
    log_in_as @user
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json

    get "/api/v1/channels/#{@channel_a.id}", as: :json

    assert_response :not_found
    assert_equal @org_a.id, response.parsed_body["organization_id"]
    assert_equal "/organizations/#{@org_a.id}/channels/#{@channel_a.id}", response.parsed_body["redirect_path"]
  end

  test "deleted, inaccessible and other people's channels still get the plain not found" do
    other = create_user("tabs-other@example.com", "Tabs Other")
    OrganizationMembership.create!(user: other, organization: @org_a, role: "member")
    private_one = Channel.create!(name: "a-private", kind: :private_channel, organization: @org_a, created_by: other)
    ChannelMembership.create!(user: other, channel: private_one)
    deleted = Channel.create!(name: "a-deleted", organization: @org_a, created_by: @user)
    ChannelMembership.create!(user: @user, channel: deleted)
    deleted.update!(deleted_at: Time.current)
    stranger_org = Organization.create!(name: "Tabs Stranger Org")
    @created_objects << stranger_org
    OrganizationMembership.create!(user: other, organization: stranger_org, role: "owner")
    strangers = stranger_org.channels.find_by(name: "General")

    log_in_as @user
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json

    [ private_one, deleted, strangers ].each do |channel|
      get "/organizations/#{@org_b.id}/channels/#{channel.id}"
      assert_response :success, "#{channel.name} should render the shell"
      assert_select "div#react-root"

      get "/api/v1/channels/#{channel.id}", as: :json
      assert_response :not_found
      assert_nil response.parsed_body["redirect_path"], "#{channel.name} must not be revealed"
    end
  end

  private

  def sign_in_session
    open_session do |s|
      s.post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    end
  end
end
