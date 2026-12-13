require "test_helper"
require "minitest/mock"

# "Report message" and "Report user": POST /api/v1/reports from any member,
# GET and PATCH /api/v1/reports/:id for the organization's owners only. The
# owners hear of each new report; the reported person never does.
class ContentReportsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("reports-owner@example.com", "Olive Owner")
    @organization = create_organization("Reports Org")
    @co_owner = member("reports-co-owner@example.com", "Cora Owner", role: "owner")
    @me = member("reports-me@example.com", "Mia Me")
    @pest = member("reports-pest@example.com", "Pat Pest")
    @room = create_channel("reports-room")
    [ @me, @pest ].each { |user| ChannelMembership.create!(user: user, channel: @room) }
    @message = Message.create!(user: @pest, channel: @room, content: "<div>Something nasty</div>")
    log_in_as @me
  end

  def member(email, name, role: "member")
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: role)
    user
  end

  def report(params)
    post "/api/v1/reports", params: params, as: :json
  end

  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  test "a member reports a message with a reason, and every owner hears of it" do
    deliveries = record_deliveries { report(message_id: @message.id, reason: "  Harassment  ") }

    assert_response :created
    report = ContentReport.sole
    assert_equal [ @organization, @me, @pest, @message, "Harassment", "open" ],
      [ report.organization, report.reporter, report.reported_user, report.message, report.reason, report.status ]
    assert_equal [ @user.id, @co_owner.id ].sort, deliveries.map(&:first).sort
    assert_equal({ "type" => "content_report", "organization_id" => @organization.id, "report_id" => report.id,
      "reporter_name" => "Mia Me", "reported_user_name" => "Pat Pest", "about_message" => true },
      deliveries.first.last.deep_stringify_keys)
  end

  test "a member reports a person, with no reason" do
    report(user_id: @pest.id)

    assert_response :created
    report = ContentReport.sole
    assert_nil report.message
    assert_nil report.reason
    assert_equal @pest, report.reported_user
  end

  test "reporting the same thing again while it is open tells nobody twice" do
    report(message_id: @message.id)
    deliveries = record_deliveries { report(message_id: @message.id, reason: "Again") }

    assert_response :created
    assert_equal 1, ContentReport.count
    assert_empty deliveries
  end

  test "nobody reports themselves or their own message" do
    own = Message.create!(user: @me, channel: @room, content: "<div>Mine</div>")

    report(message_id: own.id)
    assert_response :unprocessable_entity
    report(user_id: @me.id)
    assert_response :unprocessable_entity
    assert_equal 0, ContentReport.count
  end

  test "a message in a channel the member isn't in, or deleted, is a 404" do
    secret = Channel.create!(name: "reports-secret", organization: @organization, created_by: @user, kind: :private_channel)
    ChannelMembership.create!(user: @pest, channel: secret)
    hidden = Message.create!(user: @pest, channel: secret, content: "<div>Hidden</div>")

    report(message_id: hidden.id)
    assert_response :not_found
    @message.update_column(:deleted_at, Time.current)
    report(message_id: @message.id)
    assert_response :not_found
    report(user_id: create_user("reports-stranger@example.com", "Sam Stranger").id)
    assert_response :not_found
    assert_equal 0, ContentReport.count
  end

  test "a reason over 1000 characters is refused" do
    report(message_id: @message.id, reason: "x" * 1001)

    assert_response :unprocessable_entity
    assert_equal 0, ContentReport.count
  end

  test "owners list open reports with the message's text, wherever it is" do
    dm = Channel.find_or_create_dm([ @me.id, @pest.id ], @organization)
    dm_message = Message.create!(user: @pest, channel: dm, content: "<div>In private</div>")
    report(message_id: dm_message.id, reason: "Threats")
    log_in_as @user

    get "/api/v1/reports", as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal 1, body["open_count"]
    entry = body["reports"].sole
    assert_equal "Threats", entry["reason"]
    assert_equal({ "id" => @me.id, "name" => "Mia Me" }, entry["reporter"])
    assert_equal({ "id" => @pest.id, "name" => "Pat Pest", "role" => "member" }, entry["reported_user"])
    assert_equal({ "id" => dm_message.id, "channel_id" => dm.id, "thread_root_id" => nil, "channel_name" => nil,
      "channel_kind" => "dm", "excerpt" => "In private", "deleted" => false },
      entry["message"].except("created_at"))
  end

  test "an owner resolves and reopens a report; resolved ones list apart" do
    report(user_id: @pest.id)
    report_id = ContentReport.sole.id
    log_in_as @user

    patch "/api/v1/reports/#{report_id}", params: { status: "resolved" }, as: :json
    assert_response :success
    assert_equal "resolved", response.parsed_body.dig("report", "status")
    assert_equal({ "id" => @user.id, "name" => "Olive Owner" }, response.parsed_body.dig("report", "resolved_by"))

    get "/api/v1/reports", as: :json
    assert_empty response.parsed_body["reports"]
    get "/api/v1/reports", params: { status: "resolved" }, as: :json
    assert_equal [ report_id ], response.parsed_body["reports"].map { |entry| entry["id"] }

    patch "/api/v1/reports/#{report_id}", params: { status: "open" }, as: :json
    assert_equal "open", ContentReport.find(report_id).status
    patch "/api/v1/reports/#{report_id}", params: { status: "gone" }, as: :json
    assert_response :unprocessable_entity
  end

  test "an owner deletes the reported message, even in a DM they aren't in, which resolves the report" do
    dm = Channel.find_or_create_dm([ @me.id, @pest.id ], @organization)
    dm_message = Message.create!(user: @pest, channel: dm, content: "<div>In private</div>")
    report(message_id: dm_message.id)
    report_id = ContentReport.sole.id

    delete "/api/v1/reports/#{report_id}/message", as: :json
    assert_response :not_found, "members can't"

    log_in_as @user
    delete "/api/v1/reports/#{report_id}/message", as: :json

    assert_response :success
    assert dm_message.reload.deleted?
    assert_equal [ "resolved", @user ], [ ContentReport.sole.status, ContentReport.sole.resolved_by ]
    assert_equal "message_deleted_by_owner", AuditEvent.where(organization: @organization).last&.action
  end

  test "deleting the message and removing the member keep the report" do
    report(message_id: @message.id)
    log_in_as @user

    delete "/api/v1/reports/#{ContentReport.sole.id}/message", as: :json
    assert_response :success
    delete "/api/v1/organizations/#{@organization.id}/members/#{@pest.id}", as: :json
    assert_response :success

    get "/api/v1/reports", params: { status: "resolved" }, as: :json
    entry = response.parsed_body["reports"].sole
    assert entry.dig("message", "deleted")
    assert_equal "Something nasty", entry.dig("message", "excerpt")
    assert_nil entry.dig("reported_user", "role")
  end

  test "members can't list or resolve reports, nor see another organization's" do
    report(user_id: @pest.id)

    get "/api/v1/reports", as: :json
    assert_response :not_found
    patch "/api/v1/reports/#{ContentReport.sole.id}", params: { status: "resolved" }, as: :json
    assert_response :not_found
    assert_equal "open", ContentReport.sole.status

    other_owner = create_user("reports-other-owner@example.com", "Otto Other")
    other = Organization.create!(name: "Reports Other Org")
    @created_objects << other
    OrganizationMembership.create!(user: other_owner, organization: other, role: "owner")
    log_in_as other_owner
    get "/api/v1/reports", as: :json
    assert_empty response.parsed_body["reports"]
    patch "/api/v1/reports/#{ContentReport.sole.id}", params: { status: "resolved" }, as: :json
    assert_response :not_found
  end

  test "the Reports settings page is for owners" do
    get "/organizations/#{@organization.id}/settings/reports"
    assert_response :redirect

    log_in_as @user
    get "/organizations/#{@organization.id}/settings/reports"
    assert_response :success
  end
end
