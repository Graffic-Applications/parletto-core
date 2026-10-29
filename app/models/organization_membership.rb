class OrganizationMembership < ApplicationRecord
  belongs_to :user
  belongs_to :organization

  validates :user_id, uniqueness: { scope: :organization_id }
  validates :role, presence: true, inclusion: { in: %w[owner member] }

  after_create :add_to_default_channels
  # Leaving the organization cancels the messages they scheduled in it (PCORE-219)
  after_destroy { ScheduledMessage.cancel_pending_for(user: user_id, channels: Channel.where(organization_id: organization_id).select(:id)) }
  # and drops them from its user groups (PCORE-223)
  after_destroy { UserGroupMembership.where(user_id: user_id, user_group_id: UserGroup.where(organization_id: organization_id).select(:id)).delete_all }

  # and deletes their sidebar sections there (PCORE-241)
  after_destroy { SidebarSection.where(user_id: user_id, organization_id: organization_id).destroy_all }

  scope :owners, -> { where(role: "owner") }
  scope :members, -> { where(role: "member") }

  def owner?
    role == "owner"
  end

  def member?
    role == "member"
  end

  private

  # A new member joins General and every channel owners marked default
  # (PCORE-247). Archived and deleted default channels are skipped.
  def add_to_default_channels
    general_channel = organization.channels.find_by(name: "General")
    channels = [ general_channel, *organization.channels.new_member_defaults.order(:name) ].compact.uniq
    channels.each { |channel| channel.channel_memberships.find_or_create_by(user: user) }
  end
end
