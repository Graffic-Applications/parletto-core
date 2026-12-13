# "Block user". Private to the blocker: the blocked person is never told, and
# their sends succeed as usual. A block holds in every organization the two
# share. For the blocker:
#
# - the blocked person's messages show collapsed, as "Message from a blocked
#   user" (the client does this from GET /api/v1/blocks);
# - what the blocked person sends in a DM or group DM is not delivered:
#   no live message, unread count, mention or push (Message#blocked_recipient_ids).
#
# An owner of the DM's organization can be blocked, which collapses their
# messages, but their DMs are still delivered: blocking can't shut out the
# people who moderate the organization.
class UserBlock < ApplicationRecord
  belongs_to :blocker, class_name: "User"
  belongs_to :blocked, class_name: "User"

  validates :blocked_id, uniqueness: { scope: :blocker_id }
  validate :not_self

  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  # The members of DM +channel+ who blocked +sender+ and so get nothing of
  # what they send there. None outside DMs, for an app message (nil) and for
  # an owner of the channel's organization.
  def self.blocker_ids_for(sender:, channel:)
    return Set.new unless channel.dm? && sender
    return Set.new if sender.owner_of?(channel.organization)

    where(blocked_id: sender.id, blocker_id: channel.channel_memberships.select(:user_id)).pluck(:blocker_id).to_set
  end

  def as_client_json
    {
      user_id: blocked_id,
      name: blocked.name,
      blocked_at: created_at.iso8601
    }
  end

  private

  def not_self
    errors.add(:base, "You can't block yourself") if blocker_id.present? && blocker_id == blocked_id
  end
end
