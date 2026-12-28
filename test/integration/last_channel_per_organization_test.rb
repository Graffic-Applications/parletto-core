require "test_helper"

# Opening a channel or DM remembers it on the user's membership of its
# organization, and switching to the organization answers with it, so the
# switcher reopens it on any device (PCORE-619). One that can't be opened
# any more isn't answered, and the switch opens the organization's home.
class LastChannelPerOrganizationTest < ActionDispatch::IntegrationTest
  HEADER = "X-Parletto-Organization-Id".freeze

  def setup
    @created_objects = []
    @friend = @user = create_user("last-channel-friend@example.com", "Fay Friend")
    @org_a = create_organization("Last Channel A")
    @user = create_user("last-channel-owner@example.com", "Lia Owner")
    @org_a.organization_memberships.create!(user: @user, role: "member")
    @org_b = create_organization("Last Channel B")
    @dm = Channel.find_or_create_dm([ @user.id, @friend.id ], @org_a)
    @x = Channel.create!(name: "x-marks", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @x)
  end

  test "switching back reopens the DM in one organization and the channel in the other" do
    log_in
    visit_channel @org_a, @dm
    assert_nil switch_to(@org_b)
    visit_channel @org_b, @x

    assert_equal @dm.id, switch_to(@org_a)
    assert_equal @x.id, switch_to(@org_b)
    assert_equal @dm.id, membership(@org_a).reload.last_channel_id
  end

  test "it is kept on the membership, so another device's switch reopens it" do
    phone = open_session do |s|
      s.post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
      s.get api_v1_organizations_path, as: :json
    end
    phone.post "/api/v1/channels/#{@x.id}/visit", headers: { HEADER => @org_b.id.to_s }, as: :json
    assert_equal 204, phone.response.status

    log_in
    assert_equal @x.id, switch_to(@org_b)
  end

  test "nothing remembered yet answers null" do
    log_in
    assert_nil switch_to(@org_b)
  end

  test "a deleted channel falls back" do
    remember @org_b, @x
    @x.update!(deleted_at: Time.current)
    log_in
    assert_nil switch_to(@org_b)
  end

  test "an archived channel falls back" do
    remember @org_b, @x
    @x.update!(archived_at: Time.current)
    log_in
    assert_nil switch_to(@org_b)
  end

  test "a channel the user left or was removed from falls back" do
    remember @org_b, @x
    ChannelMembership.find_by!(user: @user, channel: @x).destroy!
    log_in
    assert_nil switch_to(@org_b)
  end

  test "a DM the user closed falls back, so switching doesn't reopen it (PCORE-827)" do
    remember @org_a, @dm
    ChannelMembership.find_by!(user: @user, channel: @dm).update!(closed_at: Time.current)
    log_in
    assert_nil switch_to(@org_a)
  end

  test "a channel row deleted outright empties the column" do
    remember @org_b, @x
    @x.destroy!
    assert_nil membership(@org_b).reload.last_channel_id
  end

  test "opening a channel again doesn't write again" do
    remember @org_b, @x
    log_in
    queries = []
    callback = ->(*, payload) { queries << payload[:sql] if payload[:sql].match?(/UPDATE "organization_memberships"/) }
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
      visit_channel @org_b, @x
    end
    assert_empty queries
  end

  test "a public channel the user only previews isn't remembered" do
    preview = Channel.create!(name: "just-looking", organization: @org_b, created_by: @friend)
    log_in
    post "/api/v1/channels/#{preview.id}/visit", headers: { HEADER => @org_b.id.to_s }, as: :json
    assert_response :not_found
    assert_nil membership(@org_b).reload.last_channel_id
  end

  test "reading a channel through the API isn't a visit" do
    log_in
    get "/api/v1/channels/#{@x.id}", headers: { HEADER => @org_b.id.to_s }, as: :json
    assert_response :success
    assert_nil membership(@org_b).reload.last_channel_id
  end

  test "a channel of another organization is never remembered in this one" do
    log_in
    post "/api/v1/channels/#{@x.id}/visit", headers: { HEADER => @org_a.id.to_s }, as: :json
    assert_response :not_found
    assert_nil membership(@org_a).reload.last_channel_id
    assert_nil membership(@org_b).reload.last_channel_id
  end

  test "the page switch redirects to the remembered channel, else the home page" do
    log_in
    patch switch_organization_path(@org_b)
    assert_redirected_to channels_path

    remember @org_b, @x
    patch switch_organization_path(@org_b)
    assert_redirected_to organization_organization_channel_path(@org_b, @x)
  end

  # A notification or link names its channel: the page for it opens that
  # channel whatever was remembered (PCORE-603)
  test "a link to another channel still opens that channel" do
    other = Channel.create!(name: "linked", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: other)
    remember @org_b, @x
    log_in
    get organization_organization_channel_path(@org_b, other)
    assert_response :success
  end

  private

  # Then the page the sign-in lands on, which picks the session's organization
  def log_in
    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    get api_v1_organizations_path, as: :json
  end

  def membership(organization)
    OrganizationMembership.find_by!(user: @user, organization: organization)
  end

  def remember(organization, channel)
    membership(organization).update_column(:last_channel_id, channel.id)
  end

  # The channel page sends this once the channel or DM opens
  def visit_channel(organization, channel)
    post "/api/v1/channels/#{channel.id}/visit", headers: { HEADER => organization.id.to_s }, as: :json
    assert_response :no_content
  end

  def switch_to(organization)
    patch "/api/v1/organizations/#{organization.id}/switch", as: :json
    assert_response :success
    response.parsed_body["last_channel_id"]
  end
end
