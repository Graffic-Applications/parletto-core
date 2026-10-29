require "test_helper"

# PCORE-233: the order and cursor the audit log pages with
class AuditEventTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("audit-model@example.com", "Audit Model")
    @organization = create_organization("Audit Model Org")
  end

  def record(created_at)
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_left", target: @user, created_at: created_at)
  end

  test "newest first, ties broken by id" do
    now = Time.current
    old = record(now - 1.hour)
    tie_a = record(now)
    tie_b = record(now)
    assert_equal [ tie_b, tie_a, old ], @organization.audit_events.newest_first.to_a
  end

  test "before_cursor returns the events after the cursor in newest-first order" do
    now = Time.current
    old = record(now - 1.hour)
    tie_a = record(now)
    tie_b = record(now)

    page = @organization.audit_events.newest_first.before_cursor(created_at: tie_b.created_at, id: tie_b.id)
    assert_equal [ tie_a, old ], page.to_a
    assert_empty @organization.audit_events.before_cursor(created_at: old.created_at, id: old.id)
  end

  test "only known actions are valid" do
    event = AuditEvent.new(organization: @organization, actor: @user, action: "message_read")
    assert_not event.valid?
  end

  test "go away with the organization" do
    record(Time.current)
    assert_difference -> { AuditEvent.count }, -1 do
      @organization.destroy!
    end
  end
end
