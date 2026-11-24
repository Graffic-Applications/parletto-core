require "test_helper"

# "Send feedback": anyone signed in sends it through POST /api/v1/feedback,
# 5 an hour; server admins (see ServerAdmin) read it through
# GET /api/v1/feedback, and everyone else gets a 404 from that.
class FeedbackApiTest < ActionDispatch::IntegrationTest
  CONTEXT = {
    page_url: "https://chat.example.com/organizations/1/channels/2",
    app_version: "0.1.3+unreleased",
    revision: "9f9baa1",
    user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"
  }.freeze

  def setup
    @created_objects = []
  end

  # The server's only organization, owned by @owner, with @member in it
  def single_organization
    empty_database
    @owner = @user = create_user("feedback-owner@example.com", "Feedback Owner")
    @member = create_user("feedback-member@example.com", "Feedback Member")
    @organization = create_organization("Feedback Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  def with_server_admins(value)
    previous = ENV["PARLETTO_SERVER_ADMINS"]
    ENV["PARLETTO_SERVER_ADMINS"] = value
    yield
  ensure
    ENV["PARLETTO_SERVER_ADMINS"] = previous
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::FeedbackController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  def send_feedback(body = "The thread panel didn't open on my phone.", **context)
    post api_v1_feedback_path, params: { body: body, **CONTEXT, **context }, as: :json
  end

  def list_feedback(params = {})
    get api_v1_feedback_path, params: params, as: :json
  end

  test "a member sends feedback with the page, version and browser, and gets 201" do
    single_organization
    log_in_as @member
    get api_v1_organization_path(@organization), as: :json

    assert_difference -> { FeedbackItem.count }, 1 do
      send_feedback("  The thread panel didn't open on my phone.  ")
    end
    assert_response :created

    item = FeedbackItem.last
    assert_equal @member, item.user
    assert_equal @organization, item.organization
    assert_equal "The thread panel didn't open on my phone.", item.body
    assert_equal CONTEXT[:page_url], item.page_url
    assert_equal "0.1.3+unreleased", item.app_version
    assert_equal "9f9baa1", item.revision
    assert_equal CONTEXT[:user_agent], item.user_agent
    assert_in_delta Time.current, item.created_at, 60
    assert_equal item.id, JSON.parse(response.body).dig("feedback", "id")
  end

  test "without a user agent in the body it records the request's" do
    single_organization
    log_in_as @member
    post api_v1_feedback_path, params: { body: "Hello there" }, headers: { "User-Agent" => "TestBrowser/1.0" }, as: :json
    assert_response :created
    assert_equal "TestBrowser/1.0", FeedbackItem.last.user_agent
    assert_nil FeedbackItem.last.page_url
  end

  test "a body under 2 or over 4000 characters is a 422" do
    single_organization
    log_in_as @member

    [ "", " x ", "x" * 4001 ].each do |body|
      assert_no_difference -> { FeedbackItem.count } do
        send_feedback(body)
      end
      assert_response :unprocessable_entity
      assert JSON.parse(response.body)["errors"].any? { |error| error.start_with?("Body") }, body
    end

    send_feedback("ok")
    assert_response :created
    send_feedback("x" * 4000)
    assert_response :created
  end

  test "a sixth feedback within the hour is a 429, and the next hour takes it again" do
    single_organization
    log_in_as @member
    with_rate_limit_store do
      5.times do
        send_feedback
        assert_response :created
      end

      assert_no_difference -> { FeedbackItem.count } do
        send_feedback
      end
      assert_response :too_many_requests
      assert_equal 1.hour.to_i.to_s, response.headers["Retry-After"]

      # Per user: someone else still can
      log_in_as @owner
      send_feedback
      assert_response :created

      travel 61.minutes do
        log_in_as @member
        send_feedback
        assert_response :created
      end
    end
  end

  test "needs a login" do
    single_organization
    send_feedback
    assert_response :unauthorized
    list_feedback
    assert_response :unauthorized
  end

  test "a member gets a 404 from the list" do
    single_organization
    log_in_as @member
    send_feedback
    list_feedback
    assert_response :not_found
    assert_not_includes response.body, "thread panel"
  end

  test "the owner of the server's only organization gets every item, newest first" do
    single_organization
    log_in_as @member
    send_feedback("First thing")
    travel 1.minute do
      send_feedback("Second thing")
    end

    log_in_as @owner
    get api_v1_organization_path(@organization), as: :json
    list_feedback
    assert_response :success

    body = JSON.parse(response.body)
    assert_equal [ "Second thing", "First thing" ], body["feedback"].map { |item| item["body"] }
    first = body["feedback"].first
    assert_equal({ "id" => @member.id, "name" => "Feedback Member", "email" => "feedback-member@example.com" }, first["user"])
    assert_equal({ "id" => @organization.id, "name" => "Feedback Org" }, first["organization"])
    assert_equal CONTEXT[:page_url], first["page_url"]
    assert_equal "0.1.3+unreleased", first["app_version"]
    assert_equal "9f9baa1", first["revision"]
    assert_equal CONTEXT[:user_agent], first["user_agent"]
    assert first["created_at"].present?
    assert_equal 1, body["page"]
    assert_equal 50, body["per_page"]
    assert_equal false, body["has_more"]
  end

  test "pages 50 at a time, and per_page sets the size" do
    single_organization
    base = 2.days.ago
    52.times do |i|
      FeedbackItem.create!(user: @member, organization: @organization, body: "Item #{i}", created_at: base + i.minutes)
    end

    log_in_as @owner
    list_feedback
    body = JSON.parse(response.body)
    assert_equal 50, body["feedback"].size
    assert_equal "Item 51", body["feedback"].first["body"]
    assert_equal true, body["has_more"]

    list_feedback(page: 2)
    body = JSON.parse(response.body)
    assert_equal [ "Item 1", "Item 0" ], body["feedback"].map { |item| item["body"] }
    assert_equal false, body["has_more"]

    list_feedback(per_page: 10, page: 3)
    body = JSON.parse(response.body)
    assert_equal "Item 31", body["feedback"].first["body"]
    assert_equal 10, body["per_page"]
  end

  test "a user listed in PARLETTO_SERVER_ADMINS gets every item on a server with two organizations" do
    single_organization
    other = create_organization("Other Org")
    stranger = create_user("feedback-stranger@example.com", "Feedback Stranger")
    OrganizationMembership.create!(user: stranger, organization: other, role: "member")
    assert_equal 2, Organization.count
    FeedbackItem.create!(user: @member, organization: @organization, body: "From the first")
    FeedbackItem.create!(user: stranger, organization: other, body: "From the other")

    with_server_admins(nil) do
      log_in_as @owner
      list_feedback
      assert_response :not_found
    end

    with_server_admins(" Feedback-Member@Example.com ") do
      log_in_as @member
      list_feedback
      assert_response :success
      body = JSON.parse(response.body)
      assert_equal [ "From the first", "From the other" ].sort, body["feedback"].map { |item| item["body"] }.sort
      assert_includes body["feedback"].map { |item| item.dig("organization", "name") }, "Other Org"
    end
  end
end
