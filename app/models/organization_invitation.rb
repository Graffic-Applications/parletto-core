class OrganizationInvitation < ApplicationRecord
  belongs_to :organization
  belongs_to :invited_by, class_name: "User"
  # The invitee's inbox entry, when they already have an account
  has_many :user_notifications, dependent: :delete_all

  # As User's, so an invitation to Bo@Example.com reaches bo@example.com
  normalizes :email, with: ->(e) { e.strip.downcase }

  validates :email, presence: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :token, presence: true, uniqueness: true
  validates :email, uniqueness: { scope: :organization_id, message: "has already been invited to this organization" }
  # A guest invitation joins the invitee as a guest to the chosen
  # channels only, so they never see General, the default channels or the
  # rest of the organization. Invite links stay member-only.
  ROLES = %w[member guest].freeze
  validates :role, inclusion: { in: ROLES }
  validate :guest_channels_chosen, if: :guest?, on: :create

  before_validation :normalize_channel_ids

  before_validation :generate_token, on: :create
  before_validation :set_expiration, on: :create

  scope :pending, -> { where(accepted_at: nil) }
  scope :expired, -> { where("expires_at < ?", Time.current) }
  scope :active, -> { pending.where("expires_at > ?", Time.current) }

  # Channels +user+ can invite a guest to: the active public channels and the
  # private channels they are in
  def self.guest_channel_choices(organization, user)
    channels = organization.channels.non_direct.active
    channels.public_channels.or(channels.where(id: user.channel_memberships.select(:channel_id)))
  end

  def guest?
    role == "guest"
  end

  # The chosen channels that can still be joined: the ones whoever invited
  # them could still pick, so a channel made private since (PCORE-828) only
  # if they are in it
  def guest_channels
    return Channel.none unless guest?
    return organization.channels.non_direct.active.public_channels.where(id: channel_ids) unless invited_by

    self.class.guest_channel_choices(organization, invited_by).where(id: channel_ids)
  end

  def accepted?
    accepted_at.present?
  end

  def expired?
    expires_at < Time.current
  end

  # Raises MembershipPolicy::Denied when the organization can't take them
  def accept!(user)
    return false if accepted? || expired?

    MembershipPolicy.check_add_member!(organization, user)
    transaction do
      # Create organization membership. A guest gets no default channels
      # (see OrganizationMembership) and joins exactly the chosen ones.
      organization.organization_memberships.create!(user: user, role: role)
      guest_channels.each { |channel| channel.channel_memberships.find_or_create_by!(user: user) }
      AuditEvent.record!(organization: organization, actor: user, action: "member_joined",
        target: user, metadata: { via: "invitation", invited_by_id: invited_by_id, role: role })

      # Mark invitation as accepted
      update!(accepted_at: Time.current)
    end
    # "Bo joined #General" in each channel they came into
    JoinMessages.post_organization_join(user: user, organization: organization)
    WelcomeMessages.post_member_joined(user: user, organization: organization)

    true
  end

  def resend!
    return false if accepted?

    update!(expires_at: 7.days.from_now)
    true
  end

  private

  def normalize_channel_ids
    self.role = "member" if role.blank?
    self.channel_ids = guest? ? Array(channel_ids).map(&:to_i).select(&:positive?).uniq : []
  end

  def guest_channels_chosen
    if channel_ids.empty?
      errors.add(:base, "Choose at least one channel for a guest")
    elsif invited_by.nil? || self.class.guest_channel_choices(organization, invited_by).where(id: channel_ids).count != channel_ids.size
      errors.add(:base, "Guests can only be invited to active channels of this organization that you can see")
    end
  end

  def generate_token
    return if token.present?

    self.token = SecureRandom.urlsafe_base64(32)
  end

  def set_expiration
    return if expires_at.present?

    self.expires_at = 7.days.from_now
  end
end
