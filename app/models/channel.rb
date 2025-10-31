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
end


