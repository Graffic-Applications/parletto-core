# "Report message" and "Report user": a member tells the organization's
# owners about a message or a person, with an optional reason. Owners get a
# "content_report" notification and the list in Settings → Reports, where they
# delete the message or remove the member with the actions they already have,
# then mark the report resolved. The reporter sees nothing more of it, and the
# reported person is never told.
class ContentReport < ApplicationRecord
  STATUSES = %w[open resolved].freeze
  REASON_LENGTH = 1000
  EXCERPT_LENGTH = 500

  belongs_to :organization
  belongs_to :reporter, class_name: "User"
  belongs_to :reported_user, class_name: "User"
  belongs_to :message, optional: true
  belongs_to :resolved_by, class_name: "User", optional: true

  normalizes :reason, with: ->(value) { value.to_s.strip.presence }

  validates :status, inclusion: { in: STATUSES }
  validates :reason, length: { maximum: REASON_LENGTH }
  validate :message_is_the_reported_users

  scope :open, -> { where(status: "open") }
  scope :resolved, -> { where(status: "resolved") }
  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  after_create_commit :notify_owners

  def open?
    status == "open"
  end

  def resolve!(by:)
    update!(status: "resolved", resolved_by: by, resolved_at: Time.current)
  end

  def reopen!
    update!(status: "open", resolved_by: nil, resolved_at: nil)
  end

  # For the organization's owners. The message's text is included, deleted
  # or not, as owners can already read a deleted message's content: the
  # report may be about a private channel or DM they are not in.
  def as_client_json
    membership = organization.organization_memberships.find_by(user_id: reported_user_id)
    {
      id: id,
      status: status,
      reason: reason,
      created_at: created_at.iso8601,
      resolved_at: resolved_at&.iso8601,
      resolved_by: resolved_by && { id: resolved_by.id, name: resolved_by.name },
      reporter: { id: reporter.id, name: reporter.name },
      reported_user: {
        id: reported_user.id,
        name: reported_user.name,
        # nil once they have left or been removed
        role: membership&.role
      },
      message: message && message_json
    }
  end

  private

  def message_json
    channel = message.channel
    {
      id: message.id,
      channel_id: channel.id,
      thread_root_id: message.thread_root_id,
      channel_name: channel.dm? ? nil : channel.name,
      channel_kind: channel.kind,
      excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
      created_at: message.created_at.iso8601,
      deleted: message.deleted?
    }
  end

  def message_is_the_reported_users
    return unless message

    errors.add(:message, "is not in this organization") unless message.channel&.organization_id == organization_id
    errors.add(:reported_user, "didn't write this message") unless message.author&.id == reported_user_id
  end

  # Every owner but the reporter, in their open tabs
  def notify_owners
    payload = {
      type: "content_report",
      organization_id: organization_id,
      report_id: id,
      reporter_name: reporter.name,
      reported_user_name: reported_user.name,
      about_message: message_id.present?
    }
    organization.owners.where.not(id: reporter_id).find_each do |owner|
      NotificationBroadcaster.deliver(user: owner, payload: payload)
    end
  end
end
