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

  # PCORE-289: a new action must be given a kind, or the filter would hide it
  test "every action belongs to exactly one kind" do
    all = AuditEvent::KINDS.values.flatten
    assert_equal AuditEvent::ACTIONS.sort, all.sort
    assert_equal all.uniq, all
    assert_equal %w[membership channels security integrations settings], AuditEvent::KINDS.keys
    assert AuditEvent::KINDS.frozen?
  end

  test "filtered narrows by kind and actor, and blank means no filter" do
    other = create_user("audit-model-other@example.com", "Audit Other")
    left = record(Time.current)
    changed = AuditEvent.create!(organization: @organization, actor: other, action: "password_changed")

    assert_equal [ changed ], @organization.audit_events.filtered(kind: "security").to_a
    assert_equal [ left ], @organization.audit_events.filtered(actor_id: @user.id).to_a
    assert_empty @organization.audit_events.filtered(kind: "membership", actor_id: other.id)
    assert_equal 2, @organization.audit_events.filtered(kind: "", actor_id: nil).count
  end

  test "go away with the organization" do
    record(Time.current)
    assert_difference -> { AuditEvent.count }, -1 do
      @organization.destroy!
    end
  end
end
