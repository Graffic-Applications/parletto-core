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
end
