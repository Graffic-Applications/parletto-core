# The organization audit log (PCORE-233): who was invited (PCORE-264), who
# joined, left, was removed or changed role, which channels were created,
# archived or deleted, changes to message retention (PCORE-249), which bots
# were created and revoked (PCORE-254) and which outgoing webhooks were
# created and deleted (PCORE-272), changes to the welcome message
# (PCORE-259), whether two-factor sign-in is required (PCORE-276) and
# members turning two-factor sign-in on or off or changing their password
# (PCORE-282), incoming webhooks created and deleted and the organization
# exported or imported (PCORE-293), the audit log itself downloaded as CSV
# (PCORE-303), invite links created and revoked (PCORE-308), people added
# to or removed from private channels (PCORE-307), owners deleting other
# people's messages (PCORE-309), channels unarchived and invitations
# rescinded (PCORE-310), the organization renamed or its icon changed
# (PCORE-312) and channels renamed or made owners-only for posting
# (PCORE-314). Owners read it in Organization Settings → Audit log.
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
    two_factor_enabled
    two_factor_disabled
    password_changed
    incoming_webhook_created
    incoming_webhook_deleted
    organization_exported
    organization_imported
    audit_log_exported
    join_link_created
    join_link_revoked
    channel_member_added
    channel_member_removed
    message_deleted_by_owner
    channel_unarchived
    member_invitation_rescinded
    organization_renamed
    organization_icon_changed
    channel_updated
  ].freeze

  # The audit log's "Kind" filter (PCORE-289). Every action belongs to exactly
  # one kind; a model test checks that together they cover ACTIONS.
  KINDS = {
    "membership" => %w[member_invited member_joined member_left member_removed member_role_changed join_link_created join_link_revoked member_invitation_rescinded].freeze,
    "channels" => %w[channel_created channel_archived channel_deleted channel_member_added channel_member_removed message_deleted_by_owner channel_unarchived channel_updated].freeze,
    "security" => %w[two_factor_required two_factor_requirement_removed two_factor_enabled two_factor_disabled password_changed].freeze,
    "integrations" => %w[bot_created bot_revoked outgoing_webhook_created outgoing_webhook_deleted incoming_webhook_created incoming_webhook_deleted].freeze,
    "settings" => %w[message_retention_changed welcome_message_changed organization_exported organization_imported audit_log_exported organization_renamed organization_icon_changed].freeze
  }.freeze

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

  # The audit log filters (PCORE-289): a kind from KINDS and the member who
  # acted, either may be blank. Call on an organization's events, so an actor
  # from elsewhere matches nothing. from and to (PCORE-311) are Dates, whole
  # days in UTC, both inclusive, either may be nil.
  scope :filtered, ->(kind: nil, actor_id: nil, from: nil, to: nil) {
    events = all
    events = events.where(action: KINDS.fetch(kind)) if kind.present?
    events = events.where(actor_id: actor_id) if actor_id.present?
    events = events.where(created_at: from.in_time_zone("UTC").beginning_of_day..) if from
    events = events.where(created_at: ..to.in_time_zone("UTC").end_of_day) if to
    events
  }

  # The actor's name. A member who deleted their account (member_left with
  # account_deleted) keeps the name they had then on that row (PCORE-306);
  # anywhere else a deleted user shows as "Deleted user", as do rows written
  # before names were kept.
  def actor_name
    account_deletion_name || actor.name
  end

  # Users are anonymized rather than deleted, so a deleted user shows as
  # "Deleted user", except on their own account deletion row. Channels and
  # bots show the name they had when the event happened. Nil without a target.
  def target_name
    return nil unless target_type

    case target
    when User then (target_id == actor_id && account_deletion_name) || target.name
    when Channel, Bot then metadata["name"] || metadata["channel_name"] || target.name
    # Join links (PCORE-308) have no name, and their token is never shown
    when OrganizationJoinLink then "join link"
    # Deleted outgoing webhooks (PCORE-272) are gone, so only their name is left
    else metadata["name"]
    end
  end

  def self.record!(organization:, actor:, action:, target: nil, metadata: {})
    create!(organization: organization, actor: actor, action: action, target: target, metadata: metadata)
  end

  # Someone added to or removed from a private channel (PCORE-307): adding
  # them grants the channel's whole history. Public channels are open to
  # everyone and DMs aren't channels here, so neither records anything. Call
  # inside the transaction that changes the membership. +self+ when +user+
  # left on their own.
  def self.record_channel_membership!(action, channel:, actor:, user:)
    return unless channel.private_channel?

    record!(organization: channel.organization, actor: actor, action: action, target: channel,
      metadata: { channel_name: channel.name, user_name: user.name, user_id: user.id, self: actor == user })
  end

  # Account changes (two-factor sign-in, password) belong to one person across
  # organizations, so each organization they are in at that moment gets its
  # own event. A user in no organization records nothing.
  def self.record_for_organizations_of!(user, action:, metadata: {})
    user.organization_memberships.includes(:organization).each do |membership|
      record!(organization: membership.organization, actor: user, action: action, metadata: metadata)
    end
  end

  private

  def account_deletion_name
    metadata["name"].presence if action == "member_left" && metadata["account_deleted"]
  end
end
