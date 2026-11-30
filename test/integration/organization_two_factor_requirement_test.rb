require "test_helper"

# Owners require two-factor sign-in in Settings → Details; members
# without it get only the setup page, and a 403 with the code
# two_factor_required from /api/v1, until theirs is on.
class OrganizationTwoFactorRequirementTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @user = create_user("tfa-owner-#{SecureRandom.hex(4)}@example.com", "Olive Owner")
    @organization = create_organization("Locked Down")
    @member = create_user("tfa-member-#{SecureRandom.hex(4)}@example.com", "Mia Member")
    @organization.organization_memberships.create!(user: @member, role: "member")
    @channel = create_channel("plans")
    ChannelMembership.create!(user: @member, channel: @channel)
  end

  # After log_in_as: with it on, a password alone doesn't start a session
  def enable_two_factor(user)
    user.start_two_factor_setup!
    user.enable_two_factor!(ROTP::TOTP.new(user.reload.otp_secret).now)
  end

  def set_requirement(value, organization = @organization)
    patch organization_organization_settings_details_path(organization),
      params: { organization: { require_two_factor: value } }, as: :json
  end

  def require_two_factor!
    @organization.update!(require_two_factor: true)
  end

  def assert_two_factor_required_json
    assert_response :forbidden
    assert_equal "two_factor_required", response.parsed_body["code"]
    assert_equal organization_two_factor_required_path(@organization), response.parsed_body["redirect_url"]
  end

  # --- The toggle ----------------------------------------------------------------

  test "an owner with two-factor sign-in turns it on and off, each change in the audit log" do
    log_in_as @user
    enable_two_factor(@user)
    session[:current_organization_id] = @organization.id

    assert_difference -> { @organization.audit_events.count }, 2 do
      set_requirement(true)
      assert_response :success
      assert @organization.reload.require_two_factor?
      assert_equal true, response.parsed_body.dig("organization", "require_two_factor")

      # No change, no event
      set_requirement(true)
      assert_response :success

      set_requirement(false)
      assert_response :success
      assert_not @organization.reload.require_two_factor?
    end

    events = @organization.audit_events.order(:id).last(2)
    assert_equal %w[two_factor_required two_factor_requirement_removed], events.map(&:action)
    assert events.all? { |e| e.actor == @user }
  end

  test "an owner without two-factor sign-in can't turn it on" do
    log_in_as @user

    assert_no_difference -> { @organization.audit_events.count } do
      set_requirement(true)
    end
    assert_response :unprocessable_entity
    assert_equal [ "Turn on two-factor sign-in for your own account first" ], response.parsed_body["errors"]
    assert_not @organization.reload.require_two_factor?
  end

  test "only owners can change it" do
    log_in_as @member
    enable_two_factor(@member)
    session[:current_organization_id] = @organization.id

    set_requirement(true)
    assert_response :forbidden
    assert_not @organization.reload.require_two_factor?
  end

  test "the organization JSON and the owner export include the setting" do
    log_in_as @user
    enable_two_factor(@user)
    require_two_factor!
    session[:current_organization_id] = @organization.id

    get "/api/v1/organizations/#{@organization.id}", as: :json
    assert_response :success
    assert_equal true, response.parsed_body.dig("organization", "require_two_factor")

    get organization_organization_settings_export_path(@organization)
    assert_response :success
    assert_equal true, JSON.parse(response.body).dig("organization", "require_two_factor")
  end

  # --- Members without it --------------------------------------------------------

  test "a member without two-factor sign-in is sent to the setup page and back" do
    require_two_factor!
    log_in_as @member
    session[:current_organization_id] = @organization.id

    channel_path = organization_organization_channel_path(@organization, @channel)
    get channel_path
    assert_redirected_to organization_two_factor_required_path(@organization, return_to: channel_path)

    get organization_organization_root_path(@organization)
    assert_response :redirect
    assert_match %r{/organizations/#{@organization.id}/two-factor-required}, response.location

    get organization_two_factor_required_path(@organization, return_to: channel_path)
    assert_response :success

    get "/api/v1/channels", as: :json
    assert_two_factor_required_json
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_two_factor_required_json
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "hi" } }, as: :json
    assert_two_factor_required_json
    assert_equal 0, @channel.messages.count

    # Turning it on works, then the organization opens
    post "/api/v1/users/current/two_factor/setup", as: :json
    assert_response :success
    post "/api/v1/users/current/two_factor",
      params: { otp_code: ROTP::TOTP.new(@member.reload.otp_secret).now, current_password: "parletto-demo-42" }, as: :json
    assert_response :success

    get "/api/v1/channels", as: :json
    assert_response :success
    get organization_two_factor_required_path(@organization, return_to: channel_path)
    assert_redirected_to channel_path
  end

  test "the setup page only returns to paths on this site" do
    log_in_as @member
    get organization_two_factor_required_path(@organization, return_to: "//evil.example/")
    assert_redirected_to organization_organization_root_path(@organization)
  end

  # CodeQL rb/url-redirection: browsers drop tabs and newlines and read a
  # backslash as a slash, so "/\t/evil" is "//evil" to them. Those go to the
  # organization; escaped ones stay paths on this host.
  test "return_to can't send the browser to another host" do
    log_in_as @member
    [ "/\t/evil.com", "/\n/evil.com", "/\r\n/evil.com", "/ /evil.com", "/\\evil.com", "\\\\evil.com",
      "https://evil.com", "javascript:alert(1)", " //evil.com" ].each do |return_to|
      get organization_two_factor_required_path(@organization, return_to: return_to)
      assert_redirected_to organization_organization_root_path(@organization), return_to.inspect
    end
    [ "/%09/evil.com", "/%2F/evil.com", "/%5Cevil.com", "/@evil.com" ].each do |return_to|
      get organization_two_factor_required_path(@organization, return_to: return_to)
      assert_equal "http://www.example.com#{return_to}", response.location
    end
  end

  test "the account itself stays usable: settings, the current user, logout and download my data" do
    require_two_factor!
    log_in_as @member
    session[:current_organization_id] = @organization.id

    get user_settings_about_path
    assert_response :success
    get "/api/v1/users/current", as: :json
    assert_response :success
    get "/api/v1/organizations", as: :json
    assert_response :success
    get user_data_export_path
    assert_response :success

    delete logout_path
    assert_response :redirect
    get "/api/v1/users/current", as: :json
    assert_response :unauthorized
  end

  test "guests are members and are covered" do
    guest = create_user("tfa-guest-#{SecureRandom.hex(4)}@example.com", "Gail Guest")
    @organization.organization_memberships.create!(user: guest, role: "guest")
    ChannelMembership.create!(user: guest, channel: @channel)
    require_two_factor!
    log_in_as guest
    session[:current_organization_id] = @organization.id

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_two_factor_required_json
  end

  test "owners without two-factor sign-in are covered too, so they can't turn it off" do
    require_two_factor!
    log_in_as @user
    session[:current_organization_id] = @organization.id

    set_requirement(false)
    assert_two_factor_required_json
    assert @organization.reload.require_two_factor?
  end

  # --- Not affected --------------------------------------------------------------

  test "a member with two-factor sign-in is unaffected" do
    require_two_factor!
    log_in_as @member
    enable_two_factor(@member)
    session[:current_organization_id] = @organization.id

    get organization_organization_channel_path(@organization, @channel)
    assert_response :success
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
  end

  test "bot tokens are not sessions and pass" do
    require_two_factor!
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "CI bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)

    get "/api/v1/channels/#{@channel.id}/messages", headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :success
  end

  test "the member's other organizations are unaffected" do
    require_two_factor!
    other = Organization.create!(name: "Relaxed")
    @created_objects << other
    other.organization_memberships.create!(user: @member, role: "member")
    other_channel = Channel.create!(name: "relaxed-talk", organization: other, created_by: @member)
    ChannelMembership.create!(user: @member, channel: other_channel)
    log_in_as @member
    session[:current_organization_id] = @organization.id

    # Opening the other organization moves the session there
    get organization_organization_channel_path(other, other_channel)
    assert_response :success
    get "/api/v1/channels/#{other_channel.id}/messages", as: :json
    assert_response :success

    # And back
    get organization_organization_root_path(@organization)
    assert_response :redirect
    assert_match %r{/two-factor-required}, response.location
  end

  test "an organization that doesn't require it lets everyone in" do
    log_in_as @member
    session[:current_organization_id] = @organization.id

    get "/api/v1/channels", as: :json
    assert_response :success
  end
end
