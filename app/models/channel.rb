class Channel < ApplicationRecord
  belongs_to :organization
  has_many :messages, dependent: :destroy
  has_many :channel_memberships, dependent: :destroy
  has_many :users, through: :channel_memberships

  enum :kind, { public_channel: 0, private_channel: 1, dm: 2 }

  validates :name, presence: true, length: { minimum: 2, maximum: 100 }, unless: :dm?

  scope :for_organization, ->(organization) { where(organization: organization) }
  scope :accessible_by_user, ->(user) {
    joins(:organization)
      .joins("JOIN organization_memberships ON organization_memberships.organization_id = organizations.id")
      .where(organization_memberships: { user: user })
  }

  scope :direct_messages, -> { where(kind: kinds[:dm]) }
  scope :non_direct, -> { where.not(kind: kinds[:dm]) }
  scope :public_channels, -> { where(kind: kinds[:public_channel]) }
  scope :private_channels, -> { where(kind: kinds[:private_channel]) }

  # Find a DM channel with exactly the given member IDs
  scope :with_exact_members, ->(member_ids) {
    joins(:channel_memberships)
      .where(channel_memberships: { user_id: member_ids })
      .group("channels.id")
      .having("COUNT(DISTINCT channel_memberships.user_id) = ? AND COUNT(channel_memberships.id) = ?", member_ids.size, member_ids.size)
  }

  # Find or create a direct message channel with given members
  # @param member_ids [Array<Integer>] Array of user IDs
  # @param organization [Organization] The organization to create the DM in
  # @return [Channel] The found or newly created DM channel
  def self.find_or_create_dm(member_ids, organization)
    member_ids = Array(member_ids).map(&:to_i).uniq.sort

    # Find existing DM with exactly these members
    existing = organization.channels
      .direct_messages
      .with_exact_members(member_ids)
      .first

    return existing if existing

    # Create new DM channel
    channel = organization.channels.build(kind: :dm)
    return nil unless channel.save

    # Create memberships for all members
    member_ids.each do |user_id|
      ChannelMembership.create!(channel: channel, user_id: user_id)
    end

    channel
  end
end
