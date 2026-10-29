class OrganizationMembership < ApplicationRecord
  belongs_to :user
  belongs_to :organization

  validates :user_id, uniqueness: { scope: :organization_id }
  # A guest (PCORE-252) sees only the channels they were added to; see
  # Channel#visible_to? and User#guest_of?
  ROLES = %w[owner member guest].freeze
  validates :role, presence: true, inclusion: { in: ROLES }

  after_create :add_to_default_channels, unless: :guest?
  # Org-wide fanout never holds a guest: becoming one leaves General and the
  # default channels, and a guest made a member joins them like a new member
  after_update :leave_default_channels, if: -> { saved_change_to_role? && guest? }
  after_update :add_to_default_channels, if: -> { saved_change_to_role? && role_before_last_save == "guest" }
  # Leaving the organization cancels the messages they scheduled in it (PCORE-219)
  after_destroy { ScheduledMessage.cancel_pending_for(user: user_id, channels: Channel.where(organization_id: organization_id).select(:id)) }
  # and drops them from its user groups (PCORE-223)
  after_destroy { UserGroupMembership.where(user_id: user_id, user_group_id: UserGroup.where(organization_id: organization_id).select(:id)).delete_all }

  # and deletes their sidebar sections there (PCORE-241)
  after_destroy { SidebarSection.where(user_id: user_id, organization_id: organization_id).destroy_all }

  scope :owners, -> { where(role: "owner") }
  scope :members, -> { where(role: "member") }
  scope :guests, -> { where(role: "guest") }

  def owner?
    role == "owner"
  end

  def member?
    role == "member"
  end

  def guest?
    role == "guest"
  end

  private

  def default_channels
    general_channel = organization.channels.find_by(name: "General")
    [ general_channel, *organization.channels.new_member_defaults.order(:name) ].compact.uniq
  end

  # A new member joins General and every channel owners marked default
  # (PCORE-247). Archived and deleted default channels are skipped.
  def add_to_default_channels
    default_channels.each { |channel| channel.channel_memberships.find_or_create_by(user: user) }
  end

  def leave_default_channels
    ChannelMembership.where(user: user, channel: default_channels).destroy_all
  end
end
