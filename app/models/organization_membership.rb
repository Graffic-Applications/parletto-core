class OrganizationMembership < ApplicationRecord
  belongs_to :user
  belongs_to :organization
  # The channel or DM last opened here; see #remembered_channel
  belongs_to :last_channel, class_name: "Channel", optional: true

  validates :user_id, uniqueness: { scope: :organization_id }
  # A guest sees only the channels they were added to; see
  # Channel#visible_to? and User#guest_of?
  ROLES = %w[owner member guest].freeze
  validates :role, presence: true, inclusion: { in: ROLES }

  after_create :add_to_default_channels, unless: :guest?
  # Org-wide fanout never holds a guest: becoming one leaves General and the
  # default channels, and a guest made a member joins them like a new member
  after_update :leave_default_channels, if: -> { saved_change_to_role? && guest? }
  after_update :add_to_default_channels, if: -> { saved_change_to_role? && role_before_last_save == "guest" }
  # Leaving the organization cancels the messages they scheduled in it
  after_destroy { ScheduledMessage.cancel_pending_for(user: user_id, channels: Channel.where(organization_id: organization_id).select(:id)) }
  # and drops them from its user groups
  after_destroy { UserGroupMembership.where(user_id: user_id, user_group_id: UserGroup.where(organization_id: organization_id).select(:id)).delete_all }

  # and deletes their sidebar sections there
  after_destroy { SidebarSection.where(user_id: user_id, organization_id: organization_id).destroy_all }

  # Their open tabs and devices refetch the organizations switcher; deleting
  # the organization destroys every membership, so it reaches all members
  # (one after_commit: after_create_commit and after_destroy_commit naming
  # the same method keep only the last)
  after_commit :broadcast_organizations_changed, on: [ :create, :destroy ]
  after_update_commit -> { broadcast_organizations_changed if saved_change_to_role? }
  # A host counting seats hears of joins, leaves and role changes; not of
  # the organization's own deletion (see MembershipPolicy)
  after_commit :notify_membership_policy, on: [ :create, :destroy ], unless: :destroyed_with_organization?
  after_update_commit -> { notify_membership_policy if saved_change_to_role? }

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

  # Opening a channel or DM in the organization remembers it, so switching
  # back to the organization opens it again (PCORE-619). One write per
  # change, not per visit.
  def remember_channel(channel)
    update_column(:last_channel_id, channel.id) unless last_channel_id == channel.id
  end

  # The remembered channel while it can still be opened: in this
  # organization, not deleted or archived, and the user still in it, and
  # not a DM they closed since (PCORE-827): opening it would reopen it.
  # Otherwise nil, and switching opens the organization's home.
  def remembered_channel
    return unless last_channel_id

    organization.channels.active
      .where(id: ChannelMembership.where(user_id: user_id).open_conversations.select(:channel_id))
      .find_by(id: last_channel_id)
  end

  private

  # and the other members' "@" suggestions pick them up or drop them, or
  # a role change in or out of guest (PCORE-652). Deleting the organization
  # leaves no one to tell.
  def broadcast_organizations_changed
    MembershipBroadcast.organizations_changed(user_id, organization_id: organization_id)
    return if destroyed_with_organization?

    MembershipBroadcast.organization_members_changed(organization)
  end

  def destroyed_with_organization?
    destroyed_by_association&.active_record == Organization
  end

  def notify_membership_policy
    MembershipPolicy.on_membership_change(organization)
  end

  def default_channels
    general_channel = organization.channels.find_by(name: "General")
    [ general_channel, *organization.channels.new_member_defaults.order(:name) ].compact.uniq
  end

  # A new member joins General and every channel owners marked default.
  # Archived and deleted default channels are skipped.
  def add_to_default_channels
    default_channels.each { |channel| channel.channel_memberships.find_or_create_by(user: user) }
  end

  def leave_default_channels
    ChannelMembership.where(user: user, channel: default_channels).destroy_all
  end
end
