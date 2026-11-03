# The organization audit log (PCORE-233): who was invited (PCORE-264), who
# joined, left, was removed or changed role, which channels were created,
# archived or deleted, changes to message retention (PCORE-249), which bots
# were created and revoked (PCORE-254) and which outgoing webhooks were
# created and deleted (PCORE-272), changes to the welcome message
# (PCORE-259) and whether two-factor sign-in is required (PCORE-276). Owners
# read it in Organization
# Settings → Audit log.
#
# Events are written with AuditEvent.record! from the services and controllers
# that perform those actions, not from model callbacks. Rows are never updated;
# users are anonymized rather than destroyed, so a deleted user's events stay
# and show "Deleted user".
class AuditEvent < ApplicationRecord
  ACTIONS = %w[
    member_invited
    member_joined
    member_left
    member_removed
    member_role_changed
    channel_created
    channel_archived
    channel_deleted
    message_retention_changed
    bot_created
    bot_revoked
    outgoing_webhook_created
    outgoing_webhook_deleted
    welcome_message_changed
    two_factor_required
    two_factor_requirement_removed
  ].freeze

  belongs_to :organization
  belongs_to :actor, class_name: "User"
  belongs_to :target, polymorphic: true, optional: true

  validates :action, inclusion: { in: ACTIONS }

  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  # Events older than the one the cursor points at, for "Load older"
  scope :before_cursor, ->(created_at:, id:) {
    where("audit_events.created_at < :created_at OR (audit_events.created_at = :created_at AND audit_events.id < :id)",
      created_at: created_at, id: id)
  }

  def self.record!(organization:, actor:, action:, target: nil, metadata: {})
    create!(organization: organization, actor: actor, action: action, target: target, metadata: metadata)
  end
end
