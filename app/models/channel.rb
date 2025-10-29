class Channel < ApplicationRecord
  belongs_to :organization
  has_many :messages, dependent: :destroy
  has_many :channel_memberships, dependent: :destroy
  has_many :users, through: :channel_memberships

  validates :name, presence: true, length: { minimum: 2, maximum: 100 }

  scope :for_organization, ->(organization) { where(organization: organization) }
  scope :accessible_by_user, ->(user) {
    joins(:organization)
      .joins("JOIN organization_memberships ON organization_memberships.organization_id = organizations.id")
      .where(organization_memberships: { user: user })
  }
end


