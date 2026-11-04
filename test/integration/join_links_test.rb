require "test_helper"
require "minitest/mock"

# PCORE-231: owners manage shareable invite links through /api/v1/join_links
# (organization from the session); anyone opens /join/:token, and signed-in
# visitors join with a POST.
class JoinLinksTest < ActionDispatch::IntegrationTest
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @member = new_user("member")
    @organization.organization_memberships.create!(user: @member, role: "member")
    @outsider = new_user("outsider")
  end

  def new_user(prefix)
    User.create!(name: prefix.capitalize, email: "#{prefix}-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  def create_link(organization: @organization, **attributes)
    organization.join_links.create!(created_by: organization.owners.first || @owner, expires_at: 7.days.from_now, **attributes)
  end

  # Managing links

  test "an owner creates a link and gets its URL once" do
    log_in_as @owner

    assert_difference "OrganizationJoinLink.count", 1 do
      post "/api/v1/join_links", params: { join_link: { expires_in: "30_days", max_uses: 3 } }, as: :json
    end

    assert_response :created
    body = response.parsed_body["join_link"]
    link = OrganizationJoinLink.find(body["id"])
    assert_equal @organization, link.organization
    assert_equal @owner, link.created_by
    assert_equal 3, link.max_uses
    assert_in_delta 30.days.from_now, link.expires_at, 5.seconds
    token = body["url"][%r{/join/([^/?]+)\z}, 1]
    assert_equal link, OrganizationJoinLink.find_by_token(token)

    get "/api/v1/join_links", as: :json
    assert_response :success
    listed = response.parsed_body["join_links"].find { |l| l["id"] == link.id }
    assert_equal({ "status" => "active", "uses_count" => 0, "max_uses" => 3, "created_by_name" => @owner.name }, listed.slice("status", "uses_count", "max_uses", "created_by_name"))
    assert_not listed.key?("url")
    assert_not response.body.include?(token)
  end

  test "never and no max uses are allowed; other expiries are refused" do
    log_in_as @owner

    post "/api/v1/join_links", params: { join_link: { expires_in: "never" } }, as: :json
    assert_response :created
    assert_nil OrganizationJoinLink.find(response.parsed_body["join_link"]["id"]).expires_at

    post "/api/v1/join_links", params: { join_link: { expires_in: "1_year" } }, as: :json
    assert_response :unprocessable_entity

    post "/api/v1/join_links", params: { join_link: { expires_in: "1_day", max_uses: 0 } }, as: :json
    assert_response :unprocessable_entity
  end

  test "an owner revokes a link and it stops working" do
    link = create_link
    log_in_as @owner

    delete "/api/v1/join_links/#{link.id}", as: :json

    assert_response :success
    assert link.reload.revoked?
    get "/api/v1/join_links", as: :json
    assert_not response.parsed_body["join_links"].any? { |l| l["id"] == link.id }
  end

  test "a member cannot list, create or revoke links (403)" do
    link = create_link
    log_in_as @member

    get "/api/v1/join_links", as: :json
    assert_response :forbidden

    assert_no_difference "OrganizationJoinLink.count" do
      post "/api/v1/join_links", params: { join_link: { expires_in: "7_days" } }, as: :json
    end
    assert_response :forbidden

    delete "/api/v1/join_links/#{link.id}", as: :json
    assert_response :forbidden
    assert_not link.reload.revoked?
  end

  test "signed out, the API is 401" do
    get "/api/v1/join_links", as: :json
    assert_response :unauthorized

    post "/api/v1/join_links", params: { join_link: { expires_in: "7_days" } }, as: :json
    assert_response :unauthorized
  end

  test "an owner cannot see or revoke another organization's links" do
    other_link = create_link(organization: organizations(:two))
    log_in_as @owner

    get "/api/v1/join_links", as: :json
    assert_not response.parsed_body["join_links"].any? { |l| l["id"] == other_link.id }

    delete "/api/v1/join_links/#{other_link.id}", as: :json
    assert_response :not_found
    assert_not other_link.reload.revoked?
  end

  # PCORE-308
  test "creating a link records one audit event with its expiry and max uses but not its token" do
    log_in_as @owner

    assert_difference -> { @organization.audit_events.count }, 1 do
      post "/api/v1/join_links", params: { join_link: { expires_in: "7_days", max_uses: 10 } }, as: :json
    end
    assert_response :created
    url = response.parsed_body.dig("join_link", "url")
    link = OrganizationJoinLink.find(response.parsed_body.dig("join_link", "id"))

    event = @organization.audit_events.sole
    assert_equal "join_link_created", event.action
    assert_equal @owner, event.actor
    assert_equal link, event.target
    assert_equal "join link", event.target_name
    assert_equal({ "expires_in" => "7_days", "max_uses" => 10 }, event.metadata)
    token = url[%r{/join/([^/?]+)\z}, 1]
    row = event.attributes.merge("target_name" => event.target_name).to_json
    [ url, token, link.token_digest, "token" ].each { |secret| assert_not_includes row, secret }
  end

  test "a link that never expires and has no limit records that" do
    log_in_as @owner

    post "/api/v1/join_links", params: { join_link: { expires_in: "never" } }, as: :json

    assert_response :created
    assert_equal({ "expires_in" => "never", "max_uses" => nil }, @organization.audit_events.sole.metadata)
  end

  test "a refused create records no audit event" do
    log_in_as @owner

    assert_no_difference -> { AuditEvent.count } do
      post "/api/v1/join_links", params: { join_link: { expires_in: "1_year" } }, as: :json
      assert_response :unprocessable_entity
      post "/api/v1/join_links", params: { join_link: { expires_in: "1_day", max_uses: 0 } }, as: :json
      assert_response :unprocessable_entity
    end
  end

  test "revoking a link records one audit event with its uses and expiry" do
    link = create_link(max_uses: 10)
    link.join!(@outsider)
    link = OrganizationJoinLink.find(link.id)
    log_in_as @owner

    assert_difference -> { @organization.audit_events.where(action: "join_link_revoked").count }, 1 do
      delete "/api/v1/join_links/#{link.id}", as: :json
    end
    assert_response :success

    event = @organization.audit_events.where(action: "join_link_revoked").sole
    assert_equal @owner, event.actor
    assert_equal [ "OrganizationJoinLink", link.id ], [ event.target_type, event.target_id ]
    assert_equal({ "uses" => 1, "max_uses" => 10, "expires_at" => link.expires_at.iso8601 }, event.metadata)
    assert_not_includes event.metadata.to_json, link.token_digest
    assert_not event.metadata.key?("token")

    assert_no_difference -> { AuditEvent.count }, "revoking it again records nothing" do
      delete "/api/v1/join_links/#{link.id}", as: :json
    end
    assert_response :success
  end

  test "a member's create and revoke (403) record nothing" do
    link = create_link
    log_in_as @member

    assert_no_difference -> { AuditEvent.count } do
      post "/api/v1/join_links", params: { join_link: { expires_in: "7_days" } }, as: :json
      assert_response :forbidden
      delete "/api/v1/join_links/#{link.id}", as: :json
      assert_response :forbidden
    end
  end

  # Opening and joining

  test "signed in, the link names the organization and POST joins it" do
    link = create_link
    log_in_as @outsider

    get "/join/#{link.token}"
    assert_response :success

    get "/join/#{link.token}", as: :json
    assert_equal({ "valid" => true, "logged_in" => true, "already_member" => false }, response.parsed_body.slice("valid", "logged_in", "already_member"))
    assert_equal @organization.name, response.parsed_body["organization"]["name"]
    assert_not @outsider.member_of?(@organization), "opening the link alone does not join"

    post "/join/#{link.token}", as: :json

    assert_response :success
    assert_equal "/organizations/#{@organization.id}", response.parsed_body["redirect_url"]
    assert @outsider.member_of?(@organization)
    assert_equal "member", @outsider.organization_membership_for(@organization).role
    assert_equal 1, link.reload.uses_count
    assert_equal @organization.id, session[:current_organization_id]
  end

  test "a member opening the link lands in the organization without using it" do
    link = create_link(max_uses: 1)
    log_in_as @member

    get "/join/#{link.token}"
    assert_redirected_to "/organizations/#{@organization.id}"

    post "/join/#{link.token}", as: :json
    assert_response :success
    assert_equal false, response.parsed_body["joined"]
    assert_equal 0, link.reload.uses_count
  end

  test "expired, revoked, used-up and unknown links say the link is no longer valid" do
    expired = create_link(expires_at: 1.hour.from_now)
    revoked = create_link.tap(&:revoke!)
    used_up = create_link(max_uses: 1)
    used_up.join!(new_user("first"))
    log_in_as @outsider

    travel 2.hours do
      [ expired.token, revoked.token, used_up.token, "unknown-token" ].each do |token|
        get "/join/#{token}", as: :json
        assert_response :not_found
        assert_equal [ "This invite link is no longer valid" ], response.parsed_body["errors"]

        get "/join/#{token}"
        assert_response :not_found

        post "/join/#{token}", as: :json
        assert_response :not_found
        assert_not @outsider.member_of?(@organization)
      end
    end
  end

  test "the digest stored in the database is not a token" do
    link = create_link
    log_in_as @outsider

    post "/join/#{link.token_digest}", as: :json

    assert_response :not_found
    assert_not @outsider.member_of?(@organization)
  end

  test "signed out, joining is 401 and the join page is where log-in returns" do
    link = create_link

    get "/join/#{link.token}", as: :json
    assert_equal false, response.parsed_body["logged_in"]
    assert_equal "/signup?join_token=#{link.token}", response.parsed_body["signup_url"]

    post "/join/#{link.token}", as: :json
    assert_response :unauthorized
    assert_equal 0, link.reload.uses_count

    post session_path, params: { session: { email: @outsider.email, password: "parletto-demo-42" } }
    assert_redirected_to "/join/#{link.token}"
  end

  # Sign-up through a link

  def sign_up(email, join_token:)
    post users_path, params: { user: { name: "New Person", email: email, password: "parletto-demo-42", password_confirmation: "parletto-demo-42" }, join_token: join_token }
  end

  [ "open", "invite_only" ].each do |mode|
    test "#{mode}: signing up through a link joins the organization" do
      link = create_link
      with_signup(mode) do
        get signup_path(join_token: link.token)
        assert_includes response.body, %(data-signup-join-organization="#{@organization.name}")

        assert_difference "User.count", 1 do
          sign_up("linked-#{mode}@example.com", join_token: link.token)
        end
      end

      assert_redirected_to "/organizations/#{@organization.id}"
      assert User.find_by!(email: "linked-#{mode}@example.com").member_of?(@organization)
      assert_equal 1, link.reload.uses_count
    end
  end

  test "invite_only: an invalid link does not let anyone sign up" do
    revoked = create_link.tap(&:revoke!)

    with_signup("invite_only") do
      get signup_path(join_token: revoked.token)
      assert_not_includes response.body, "data-signup-join-organization"

      assert_no_difference "User.count" do
        sign_up("nope@example.com", join_token: revoked.token)
      end
    end
    assert_redirected_to signup_path(join_token: revoked.token)
    assert_equal "This invite link is no longer valid", flash[:alert]
  end

  test "open: an invalid link still creates the account, without joining" do
    revoked = create_link.tap(&:revoke!)

    assert_difference "User.count", 1 do
      sign_up("open-invalid@example.com", join_token: revoked.token)
    end
    assert_redirected_to onboarding_organizations_path
    assert_not User.find_by!(email: "open-invalid@example.com").member_of?(@organization)
  end

  # Rate limit

  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    JoinLinksController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  test "joining is rate-limited per IP like logging in" do
    log_in_as @outsider

    with_rate_limit_store do
      10.times do
        post "/join/guess-#{SecureRandom.hex(4)}", as: :json, env: { "REMOTE_ADDR" => "203.0.113.20" }
        assert_response :not_found
      end

      link = create_link
      post "/join/#{link.token}", as: :json, env: { "REMOTE_ADDR" => "203.0.113.20" }
      assert_response :too_many_requests
      assert_not @outsider.member_of?(@organization)

      post "/join/#{link.token}", as: :json, env: { "REMOTE_ADDR" => "198.51.100.20" }
      assert_response :success
    end
  end

  test "opening links is rate-limited per IP" do
    with_rate_limit_store do
      30.times do
        get "/join/guess-#{SecureRandom.hex(4)}", as: :json, env: { "REMOTE_ADDR" => "203.0.113.21" }
        assert_response :not_found
      end

      get "/join/#{create_link.token}", as: :json, env: { "REMOTE_ADDR" => "203.0.113.21" }
      assert_response :too_many_requests
    end
  end
end
