require "test_helper"

# Server admins read parletto:doctor's checks through /api/v1/server_health,
# and open Settings → Server health. Everyone else gets a 404 from both.
class ServerHealthApiTest < ActionDispatch::IntegrationTest
  GitHubResponse = Struct.new(:code, :body)

  def setup
    @created_objects = []
    @github_calls = 0
  end

  # The server's only organization, owned by @user, with @member in it
  def single_organization
    empty_database
    @user = create_user("health-owner@example.com", "Health Owner")
    @member = create_user("health-member@example.com", "Health Member")
    @organization = create_organization("Health Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  # Two organizations (the fixtures' and one more), owned by @user
  def several_organizations
    @user = create_user("health-owner@example.com", "Health Owner")
    @organization = create_organization("Health Org")
    assert_operator Organization.count, :>, 1
  end

  # GitHub's latest release, without the network; counts the requests
  def with_latest_release(tag, &block)
    response = GitHubResponse.new("200", { tag_name: tag }.to_json)
    Net::HTTP.stub(:start, ->(*_args, **_options) { @github_calls += 1; response }, &block)
  end

  def with_server_admins(value)
    previous = ENV["PARLETTO_SERVER_ADMINS"]
    ENV["PARLETTO_SERVER_ADMINS"] = value
    yield
  ensure
    ENV["PARLETTO_SERVER_ADMINS"] = previous
  end

  def health(params = {})
    with_latest_release("v#{Parletto::VERSION}") { get api_v1_server_health_path, params: params, as: :json }
  end

  def check(body, name)
    body["checks"].find { |c| c["name"] == name }
  end

  test "the owner of the server's only organization gets every check" do
    single_organization
    log_in_as @user
    health
    assert_response :success

    body = JSON.parse(response.body)
    assert_equal Parletto.version, body["version"]
    assert_equal Parletto.revision, body["revision"]
    assert_in_delta Time.current, Time.iso8601(body["checked_at"]), 60
    expected = Net::HTTP.stub(:start, ->(*, **) { raise Net::OpenTimeout }) { Parletto::Doctor.new.results.map(&:name) }
    assert_equal expected, body["checks"].map { |c| c["name"] }
    %w[Version Credentials Secret\ key Host Mail HTTPS Push Migrations Jobs].each { |name| assert check(body, name), "no #{name} check" }
    body["checks"].each do |c|
      assert_includes %w[ok warn fail], c["status"]
      assert c["message"].present?
      assert c.key?("docs_url")
    end
    assert_equal "ok", check(body, "Version")["status"]
    assert_match(/the latest release/, check(body, "Version")["message"])
    assert_equal 1, @github_calls
  end

  test "each warning links to the docs section its message points at" do
    single_organization
    log_in_as @user
    health
    body = JSON.parse(response.body)

    # No SMTP in the test environment: Mail warns and links to the SMTP section
    mail = check(body, "Mail")
    assert_equal "warn", mail["status"]
    assert_equal "https://github.com/Graffic-Applications/parletto-core/blob/main/DEPLOYMENT.md#email-smtp", mail["docs_url"]
    assert_equal "https://github.com/Graffic-Applications/parletto-core/blob/main/DEPLOYMENT.md#background-jobs-required", check(body, "Jobs")["docs_url"]
    assert_nil check(body, "Disk space")["docs_url"]
    assert_equal "https://github.com/Graffic-Applications/parletto-core/blob/main/README.md#back-up-and-restore", check(body, "Secret key")["docs_url"]
  end

  test "keeps the latest release for an hour, and ?refresh=1 asks GitHub again" do
    single_organization
    log_in_as @user
    Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new) do
      health
      health
      assert_equal 1, @github_calls

      health(refresh: 1)
      assert_response :success
      assert_equal 2, @github_calls

      travel 61.minutes do
        health
      end
      assert_equal 3, @github_calls
    end
  end

  test "a GitHub timeout doesn't fail the page: the Version line says it could not check" do
    single_organization
    log_in_as @user
    Net::HTTP.stub(:start, ->(*_args, **_options) { raise Net::OpenTimeout }) do
      get api_v1_server_health_path, as: :json
    end
    assert_response :success
    version = check(JSON.parse(response.body), "Version")
    assert_match(/Could not check for a newer release \(Net::OpenTimeout\)/, version["message"])
  end

  test "a member of the server's only organization gets a 404" do
    single_organization
    log_in_as @member
    health
    assert_response :not_found
    assert_not_includes response.body, "checks"
  end

  test "an owner on a server with several organizations gets a 404" do
    several_organizations
    with_server_admins(nil) do
      log_in_as @user
      health
    end
    assert_response :not_found
    assert_not_includes response.body, "checks"
    assert_equal 0, @github_calls
  end

  test "a user listed in PARLETTO_SERVER_ADMINS gets every check on a server with several organizations" do
    several_organizations
    member = create_user("health-admin@example.com", "Health Admin")
    OrganizationMembership.create!(user: member, organization: @organization, role: "member")

    with_server_admins(" someone@example.com , Health-Admin@Example.com") do
      log_in_as member
      health
    end
    assert_response :success
    assert check(JSON.parse(response.body), "Version")
  end

  test "needs a login" do
    single_organization
    health
    assert_response :unauthorized
  end

  test "the page is a 404 for anyone but a server admin" do
    several_organizations
    with_server_admins(nil) do
      log_in_as @user
      get organization_organization_settings_health_path(@organization)
      assert_response :not_found
    end

    with_server_admins(@user.email) do
      get organization_organization_settings_health_path(@organization)
      assert_response :success
    end
  end

  test "organizations say whether the user is a server admin" do
    single_organization
    log_in_as @user
    get api_v1_organization_path(@organization), as: :json
    assert_equal true, JSON.parse(response.body).dig("organization", "server_admin")

    log_in_as @member
    get api_v1_organization_path(@organization), as: :json
    assert_equal false, JSON.parse(response.body).dig("organization", "server_admin")
  end
end
