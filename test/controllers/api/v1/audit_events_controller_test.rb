require "test_helper"

# PCORE-289: GET /api/v1/audit_events narrows to a kind of event and to the
# member who acted, and next_before pages within the filtered set.
class Api::V1::AuditEventsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("audit-filter-owner@example.com", "Filter Owner")
    @member = create_user("audit-filter-member@example.com", "Filter Member")
    @outsider = create_user("audit-filter-outsider@example.com", "Filter Outsider")
    @organization = create_organization("Audit Filter Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  def record(actor, action, created_at: Time.current)
    AuditEvent.create!(organization: @organization, actor: actor, action: action, created_at: created_at)
  end

  def actions
    response.parsed_body["audit_events"].map { |e| e["action"] }
  end

  def ids
    response.parsed_body["audit_events"].map { |e| e["id"] }
  end

  test "kind narrows to that kind's actions" do
    now = Time.current
    record(@member, "two_factor_enabled", created_at: now - 1.minute)
    record(@user, "member_removed", created_at: now - 2.minutes)
    record(@user, "two_factor_required", created_at: now - 3.minutes)
    record(@member, "password_changed", created_at: now - 4.minutes)
    record(@user, "message_retention_changed", created_at: now - 5.minutes)

    log_in_as @user
    get api_v1_audit_events_path, params: { kind: "security" }, as: :json
    assert_response :success
    assert_equal %w[two_factor_enabled two_factor_required password_changed], actions

    get api_v1_audit_events_path, params: { kind: "settings" }, as: :json
    assert_equal %w[message_retention_changed], actions

    get api_v1_audit_events_path, params: { kind: "channels" }, as: :json
    assert_empty actions
  end

  test "actor_id narrows to one member's actions" do
    now = Time.current
    mine = record(@user, "member_removed", created_at: now - 1.minute)
    theirs = record(@member, "password_changed", created_at: now - 2.minutes)

    log_in_as @user
    get api_v1_audit_events_path, params: { actor_id: @member.id }, as: :json
    assert_equal [ theirs.id ], ids

    get api_v1_audit_events_path, params: { actor_id: @user.id }, as: :json
    assert_equal [ mine.id ], ids
  end

  test "kind and actor_id combine" do
    now = Time.current
    wanted = record(@member, "two_factor_disabled", created_at: now - 1.minute)
    record(@user, "two_factor_required", created_at: now - 2.minutes)
    record(@member, "member_left", created_at: now - 3.minutes)

    log_in_as @user
    get api_v1_audit_events_path, params: { kind: "security", actor_id: @member.id }, as: :json
    assert_equal [ wanted.id ], ids
  end

  test "next_before pages within the filtered set" do
    now = Time.current
    security = 55.times.map do |i|
      # Other kinds and actors in between must not show up on either page
      record(@user, "member_removed", created_at: now - (2 * i).minutes)
      record(@member, "password_changed", created_at: now - (2 * i + 1).minutes)
    end

    log_in_as @user
    get api_v1_audit_events_path, params: { kind: "security", actor_id: @member.id }, as: :json
    body = response.parsed_body
    assert_equal security.first(50).map(&:id), ids
    assert body["has_more"]

    get api_v1_audit_events_path, params: { kind: "security", actor_id: @member.id, before: body["next_before"] }, as: :json
    assert_equal security.last(5).map(&:id), ids
    assert_not response.parsed_body["has_more"]
    assert_nil response.parsed_body["next_before"]
  end

  test "an actor from another organization returns nothing from either organization" do
    other = Organization.create!(name: "Other Filter Org")
    @created_objects << other
    OrganizationMembership.create!(user: @outsider, organization: other, role: "owner")
    AuditEvent.create!(organization: other, actor: @outsider, action: "password_changed")
    record(@user, "password_changed")

    log_in_as @user
    get api_v1_audit_events_path, params: { actor_id: @outsider.id }, as: :json
    assert_response :success
    assert_empty ids

    get api_v1_audit_events_path, params: { actor_id: "nonsense" }, as: :json
    assert_response :success
    assert_empty ids
  end

  test "an unknown kind is a 422 with a plain error" do
    log_in_as @user
    get api_v1_audit_events_path, params: { kind: "everything" }, as: :json
    assert_response :unprocessable_entity
    assert_equal "Unknown kind", response.parsed_body["error"]
  end

  test "blank filters return everything" do
    record(@user, "member_removed")
    record(@member, "password_changed")

    log_in_as @user
    get api_v1_audit_events_path, params: { kind: "", actor_id: "" }, as: :json
    assert_equal 2, ids.length
  end

  test "members still get 403, with or without filters" do
    log_in_as @member
    get api_v1_audit_events_path, params: { kind: "security" }, as: :json
    assert_response :forbidden
    get api_v1_audit_events_path, params: { actor_id: @member.id }, as: :json
    assert_response :forbidden
  end

  # PCORE-291: the CSV download

  def csv_lines
    assert response.body.start_with?("﻿"), "starts with a UTF-8 BOM"
    response.body.delete_prefix("﻿").split("\r\n")
  end

  test "owners download the whole log as CSV, newest first" do
    now = Time.current.change(usec: 0)
    channel = create_channel("launch")
    AuditEvent.create!(organization: @organization, actor: @user, action: "channel_created", target: channel,
      metadata: { name: "launch", private: false }, created_at: now - 2.minutes)
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_removed", target: @member,
      created_at: now - 1.minute)
    # 55 more than one JSON page: the CSV has no cursor
    55.times { |i| record(@member, "password_changed", created_at: now - (3 + i).minutes) }

    log_in_as @user
    get "/api/v1/audit_events.csv"
    assert_response :success
    assert_equal "text/csv; charset=utf-8", response.headers["Content-Type"]
    assert_match(/attachment; filename="audit-log-#{@organization.slug}-#{Date.current.strftime('%Y%m%d')}\.csv"/,
      response.headers["Content-Disposition"])

    lines = csv_lines
    assert_equal "time,actor_name,actor_email,action,target_type,target_id,target_name,metadata", lines.first
    assert_equal 58, lines.length
    assert_equal "#{(now - 1.minute).utc.iso8601},Filter Owner,audit-filter-owner@example.com,member_removed,User,#{@member.id},Filter Member,{}",
      lines[1]
    assert_equal %(#{(now - 2.minutes).utc.iso8601},Filter Owner,audit-filter-owner@example.com,channel_created,Channel,#{channel.id},launch,"{""name"":""launch"",""private"":false}"),
      lines[2]
    assert lines[3..].all? { |line| line.include?(",password_changed,") }
  end

  test "the CSV takes the same kind and actor_id filters" do
    now = Time.current
    record(@member, "two_factor_disabled", created_at: now - 1.minute)
    record(@user, "two_factor_required", created_at: now - 2.minutes)
    record(@member, "member_left", created_at: now - 3.minutes)

    log_in_as @user
    get "/api/v1/audit_events.csv", params: { kind: "security" }
    assert_equal %w[two_factor_disabled two_factor_required], csv_lines.drop(1).map { |l| l.split(",")[3] }

    get "/api/v1/audit_events.csv", params: { kind: "security", actor_id: @member.id }
    assert_equal %w[two_factor_disabled], csv_lines.drop(1).map { |l| l.split(",")[3] }

    get "/api/v1/audit_events.csv", params: { kind: "channels" }
    assert_equal 1, csv_lines.length

    get "/api/v1/audit_events.csv", params: { kind: "everything" }
    assert_response :unprocessable_entity
  end

  test "the CSV stops at MAX_ROWS, reading in batches" do
    now = Time.current
    7.times { |i| record(@member, "password_changed", created_at: now - i.minutes) }

    log_in_as @user
    stub_const(AuditLogCsv, :BATCH_SIZE, 2) do
      stub_const(AuditLogCsv, :MAX_ROWS, 5) do
        get "/api/v1/audit_events.csv"
      end
    end
    times = csv_lines.drop(1).map { |l| l.split(",").first }
    assert_equal 5, times.length
    assert_equal times.sort.reverse, times
    assert_equal now.utc.iso8601, times.first
  end

  test "CSV cells that look like formulas are escaped, and quotes, commas and newlines survive" do
    @member.update!(name: "=HYPERLINK(\"http://evil.example\",\"x\")")
    AuditEvent.create!(organization: @organization, actor: @member, action: "bot_created",
      metadata: { name: "@SUM(A1)" })
    AuditEvent.create!(organization: @organization, actor: @user, action: "channel_deleted",
      metadata: { name: "a,b\nc" }, created_at: 1.minute.ago)

    log_in_as @user
    get "/api/v1/audit_events.csv"
    body = response.body
    assert_includes body, %(,"'=HYPERLINK(""http://evil.example"",""x"")",)
    assert_includes body, %("{""name"":""@SUM(A1)""}")
    assert_includes body, %("{""name"":""a,b\\nc""}")

    assert_equal "'@SUM(A1)", AuditLogCsv.cell("@SUM(A1)")
    assert_equal "'+1", AuditLogCsv.cell("+1")
    assert_equal "'-1", AuditLogCsv.cell("-1")
    assert_equal "'\tx", AuditLogCsv.cell("\tx")
    assert_equal %("a,b\nc"), AuditLogCsv.cell("a,b\nc")
    assert_equal "", AuditLogCsv.cell(nil)
  end

  test "members get 403 for the CSV" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      get "/api/v1/audit_events.csv"
    end
    assert_response :forbidden
    assert_not_includes response.body, "time,actor_name"
  end

  test "bot tokens get 403 for the CSV" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "CSV bot")
    bot.save!
    assert_no_difference -> { AuditEvent.count } do
      get "/api/v1/audit_events.csv", headers: { "Authorization" => "Bearer #{bot.token}" }
    end
    assert_response :forbidden
  end

  # PCORE-303: each download is itself recorded

  def last_export
    AuditEvent.where(organization: @organization, action: "audit_log_exported").order(:id).last
  end

  test "a CSV download records one audit_log_exported event with the data row count" do
    now = Time.current
    3.times { |i| record(@member, "password_changed", created_at: now - (i + 1).minutes) }

    log_in_as @user
    assert_difference -> { AuditEvent.where(action: "audit_log_exported").count }, 1 do
      get "/api/v1/audit_events.csv"
    end
    assert_response :success
    assert_equal 4, csv_lines.length

    event = last_export
    assert_equal @user, event.actor
    assert_equal @organization, event.organization
    assert_nil event.target
    assert_equal "settings", AuditEvent::KINDS.find { |_, actions| actions.include?(event.action) }.first
    assert_equal({ "format" => "csv", "rows" => 3, "filters" => {} }, event.metadata)
  end

  test "the event is not in its own file, and the next download has it" do
    record(@member, "password_changed", created_at: 1.minute.ago)

    log_in_as @user
    get "/api/v1/audit_events.csv"
    assert_not_includes response.body, "audit_log_exported"
    assert_equal 2, csv_lines.length

    get "/api/v1/audit_events.csv"
    lines = csv_lines
    assert_equal 3, lines.length
    assert_includes lines[1], ",audit_log_exported,,,,"
    assert_equal 2, last_export.metadata["rows"]
  end

  test "the event stores only the filters that were set" do
    now = Time.current
    record(@member, "two_factor_disabled", created_at: now - 1.minute)
    record(@user, "two_factor_required", created_at: now - 2.minutes)

    log_in_as @user
    get "/api/v1/audit_events.csv", params: { kind: "security", actor_id: @member.id }
    assert_equal({ "format" => "csv", "rows" => 1, "filters" => { "kind" => "security", "actor_id" => @member.id } },
      last_export.metadata)

    get "/api/v1/audit_events.csv", params: { kind: "security", actor_id: "" }
    assert_equal({ "format" => "csv", "rows" => 2, "filters" => { "kind" => "security" } }, last_export.metadata)

    # The owner's two earlier downloads are their events now
    get "/api/v1/audit_events.csv", params: { actor_id: @user.id }
    assert_equal({ "format" => "csv", "rows" => 3, "filters" => { "actor_id" => @user.id } }, last_export.metadata)
  end

  test "the row count stops at MAX_ROWS" do
    4.times { |i| record(@member, "password_changed", created_at: i.minutes.ago) }

    log_in_as @user
    stub_const(AuditLogCsv, :MAX_ROWS, 2) do
      get "/api/v1/audit_events.csv"
    end
    assert_equal 2, last_export.metadata["rows"]
  end

  test "an unknown kind records nothing" do
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      get "/api/v1/audit_events.csv", params: { kind: "everything" }
    end
    assert_response :unprocessable_entity
  end

  test "a download the client drops is recorded with the rows written so far" do
    3.times { |i| record(@member, "password_changed", created_at: i.minutes.ago) }
    csv = AuditLogCsv.new(organization: @organization, exported_by: @user)

    written = 0
    assert_raises(IOError) do
      csv.each do |_line|
        written += 1
        raise IOError, "client disconnected" if written == 3
      end
    end
    assert_equal({ "format" => "csv", "rows" => 1, "filters" => {} }, last_export.metadata)
  end

  test "the JSON list records no export" do
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      get api_v1_audit_events_path, as: :json
    end
    assert_response :success
  end

  private

  def stub_const(klass, name, value)
    original = klass.const_get(name)
    klass.send(:remove_const, name)
    klass.const_set(name, value)
    yield
  ensure
    klass.send(:remove_const, name)
    klass.const_set(name, original)
  end
end
