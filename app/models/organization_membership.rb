class OrganizationMembership < ApplicationRecord
  belongs_to :user
  belongs_to :organization

  validates :user_id, uniqueness: { scope: :organization_id }
  validates :role, presence: true, inclusion: { in: %w[owner member] }

  after_create :add_to_general_channel

  scope :owners, -> { where(role: "owner") }
  scope :members, -> { where(role: "member") }

  def owner?
    role == "owner"
  end

  def member?
    role == "member"
  end

  private

  def add_to_general_channel
    general_channel = organization.chat_rooms.find_by(name: "General")
    return unless general_channel

    # Add user to the General channel if not already a member
    general_channel.chat_room_memberships.find_or_create_by(user: user)
  end
end
