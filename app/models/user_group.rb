# A named group of organization members: "@designers" in a
# channel mentions each member of the group who is in that channel.
class UserGroup < ApplicationRecord
  # @channel and @here are taken by MentionParserService
  RESERVED_HANDLES = MentionParserService::KEYWORDS
  HANDLE_FORMAT = /\A[a-z0-9][a-z0-9_-]*\z/
  # A group handle as typed in a message: whole word, not an email address
  HANDLE_PATTERN = /(?<![\w@.])@([a-z0-9][a-z0-9_-]*)(?![\w-])/i

  belongs_to :organization
  has_many :user_group_memberships, dependent: :delete_all
  has_many :users, through: :user_group_memberships

  # The groups offered after "@" refetch (PCORE-652); member changes save
  # the group too (UserGroupsController). Not when the organization goes.
  after_commit :broadcast_user_groups_changed, unless: -> { destroyed_by_association&.active_record == Organization }

  normalizes :handle, with: ->(handle) { handle.strip.delete_prefix("@").downcase }
  normalizes :name, with: ->(name) { name.strip }

  validates :handle, presence: true, length: { minimum: 2, maximum: 30 },
    format: { with: HANDLE_FORMAT, message: "can only contain lowercase letters, numbers, hyphens and underscores" },
    exclusion: { in: RESERVED_HANDLES, message: "is reserved" },
    uniqueness: { scope: :organization_id }
  validates :name, presence: true, length: { maximum: 50 }
  validate :handle_is_not_a_member_name

  # Members are org members and the org's active bots; ids from
  # elsewhere are dropped
  def member_ids=(ids)
    ids = Array(ids)
    self.user_ids = organization.users.where(id: ids).pluck(:id) +
      organization.bots.active.where(user_id: ids).pluck(:user_id)
  end

  private

  def broadcast_user_groups_changed
    MembershipBroadcast.user_groups_changed(organization)
  end

  # "@Designers" already mentions a person named Designers
  def handle_is_not_a_member_name
    return if handle.blank? || organization.nil?

    taken = organization.users.active.where(User.arel_table[:name].lower.eq(handle)).exists?
    errors.add(:handle, "is the name of a member") if taken
  end
end
