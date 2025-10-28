class User < ApplicationRecord
  has_secure_password

  has_many :messages, dependent: :destroy
  has_many :chat_room_memberships, dependent: :destroy
  has_many :chat_rooms, through: :chat_room_memberships
  has_many :organization_memberships, dependent: :destroy
  has_many :organizations, through: :organization_memberships
  has_many :sent_invitations, class_name: "OrganizationInvitation", foreign_key: "invited_by_id", dependent: :destroy

  validates :name, presence: true, length: { minimum: 2, maximum: 50 }
  validates :email, presence: true, uniqueness: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :password, presence: true, length: { minimum: 6 }, on: :create
  validates :password_confirmation, presence: true, on: :create

  # Get unread counts for all rooms this user is a member of
  def unread_counts_for_rooms
    chat_room_memberships.includes(:chat_room).each_with_object({}) do |membership, counts|
      counts[membership.chat_room.id] = membership.unread_count
    end
  end

  # Ensure user is a member of a chat room
  def ensure_membership_in(chat_room)
    chat_room_memberships.find_or_create_by(chat_room: chat_room)
  end

  # Organization-related methods
  def owned_organizations
    organizations.joins(:organization_memberships).where(organization_memberships: { role: "owner" })
  end

  def member_organizations
    organizations.joins(:organization_memberships).where(organization_memberships: { role: "member" })
  end

  def organization_membership_for(organization)
    organization_memberships.find_by(organization: organization)
  end

  def owner_of?(organization)
    organization_membership_for(organization)&.owner?
  end

  def member_of?(organization)
    organization_memberships.exists?(organization: organization)
  end
end
