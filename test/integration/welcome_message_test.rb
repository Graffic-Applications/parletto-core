require "test_helper"

# PCORE-259: owners write a welcome message through /api/v1/welcome_message
# (organization from the session); the dashboard shows it once to people who
# join afterwards, and dismissing it is kept per membership.
class WelcomeMessageTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @owner = users(:one)
    @organization = organizations(:one)
    @member = create_user("welcome-member-#{SecureRandom.hex(4)}@example.com", "Member")
    @organization.organization_memberships.create!(user: @member, role: "member")
  end

  def join(organization)
    user = create_user("welcome-new-#{SecureRandom.hex(4)}@example.com", "Newcomer")
    organization.organization_memberships.create!(user: user, role: "member")
    user
  end

  test "off until an owner writes one" do
    log_in_as @owner

    get "/api/v1/welcome_message", as: :json
    assert_response :success
    assert_nil response.parsed_body["message"]
    assert_equal 2000, response.parsed_body["max_length"]
  end

  test "an owner sets, edits and clears it, each change in the audit log" do
    log_in_as @owner

    assert_difference -> { @organization.audit_events.where(action: "welcome_message_changed").count }, 3 do
      patch "/api/v1/welcome_message", params: { message: "Say hi in **#general**" }, as: :json
      assert_response :success
      assert_equal "Say hi in **#general**", response.parsed_body["message"]

      patch "/api/v1/welcome_message", params: { message: "Say hi in #general" }, as: :json
      assert_response :success

      patch "/api/v1/welcome_message", params: { message: "" }, as: :json
      assert_response :success
      assert_nil response.parsed_body["message"]
    end
    assert_nil @organization.reload.welcome_message
    events = @organization.audit_events.where(action: "welcome_message_changed").order(:id)
    assert_equal [ @owner ], events.map(&:actor).uniq
    assert_equal [ { "from_on" => false, "to_on" => true }, { "from_on" => true, "to_on" => true },
                   { "from_on" => true, "to_on" => false } ], events.map(&:metadata)
  end

  test "saving the same text again writes no audit event" do
    @organization.update!(welcome_message: "Hello")
    log_in_as @owner

    assert_no_difference -> { @organization.audit_events.count } do
      patch "/api/v1/welcome_message", params: { message: "Hello" }, as: :json
    end
    assert_response :success
  end

  test "refuses more than 2000 characters" do
    log_in_as @owner

    patch "/api/v1/welcome_message", params: { message: "a" * 2001 }, as: :json
    assert_response :unprocessable_entity
    assert_nil @organization.reload.welcome_message
  end

  test "members can neither read nor change it" do
    log_in_as @member

    get "/api/v1/welcome_message", as: :json
    assert_response :forbidden
    patch "/api/v1/welcome_message", params: { message: "Hijacked" }, as: :json
    assert_response :forbidden
    assert_nil @organization.reload.welcome_message
  end

  test "the dashboard shows it once to someone who joins afterwards" do
    @organization.update!(welcome_message: "Welcome aboard")
    travel 1.minute
    newcomer = join(@organization)

    log_in_as newcomer
    get api_v1_dashboard_path, as: :json
    assert_response :success
    assert_equal({ "text" => "Welcome aboard", "unseen" => true }, response.parsed_body["welcome_message"])

    delete "/api/v1/dashboard/welcome_message", as: :json
    assert_response :no_content
    assert newcomer.organization_membership_for(@organization).welcome_message_dismissed_at

    get api_v1_dashboard_path, as: :json
    # Still there to reopen from the org menu, but not shown unasked
    assert_equal({ "text" => "Welcome aboard", "unseen" => false }, response.parsed_body["welcome_message"])
  end

  test "dismissing is per membership" do
    other_org = Organization.create!(name: "Other welcome org")
    other_org.update!(welcome_message: "Hi from the other org")
    @organization.update!(welcome_message: "Welcome aboard")
    travel 1.minute
    newcomer = join(@organization)
    other_org.organization_memberships.create!(user: newcomer, role: "member")
    second = join(@organization)

    log_in_as newcomer
    delete "/api/v1/dashboard/welcome_message", as: :json

    assert newcomer.organization_membership_for(@organization).reload.welcome_message_dismissed_at
    assert_nil newcomer.organization_membership_for(other_org).welcome_message_dismissed_at
    assert_nil second.organization_membership_for(@organization).welcome_message_dismissed_at
    assert other_org.welcome_message_for(newcomer.organization_membership_for(other_org))
  end

  test "people who were already members and owners are not shown it unasked" do
    @organization.update!(welcome_message: "Welcome aboard")

    log_in_as @member
    get api_v1_dashboard_path, as: :json
    assert_equal false, response.parsed_body.dig("welcome_message", "unseen")

    log_in_as @owner
    get api_v1_dashboard_path, as: :json
    assert_equal false, response.parsed_body.dig("welcome_message", "unseen")
  end

  test "null on the dashboard when off" do
    log_in_as @member
    get api_v1_dashboard_path, as: :json
    assert_nil response.parsed_body["welcome_message"]
  end

  test "the organization says whether it has one, for the org menu" do
    @organization.update!(welcome_message: "Welcome aboard")
    log_in_as @member

    get "/api/v1/organizations/#{@organization.id}", as: :json
    assert_equal true, response.parsed_body.dig("organization", "has_welcome_message")
  end
end
