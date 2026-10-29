class OrganizationInvitation < ApplicationRecord
  belongs_to :organization
  belongs_to :invited_by, class_name: "User"

  validates :email, presence: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :token, presence: true, uniqueness: true
  validates :email, uniqueness: { scope: :organization_id, message: "has already been invited to this organization" }

  before_validation :generate_token, on: :create
  before_validation :set_expiration, on: :create

  scope :pending, -> { where(accepted_at: nil) }
  scope :expired, -> { where("expires_at < ?", Time.current) }
  scope :active, -> { pending.where("expires_at > ?", Time.current) }

  def accepted?
    accepted_at.present?
  end

  def expired?
    expires_at < Time.current
  end

  def accept!(user)
    return false if accepted? || expired?

    transaction do
      # Create organization membership
      organization.organization_memberships.create!(user: user, role: "member")
      AuditEvent.record!(organization: organization, actor: user, action: "member_joined",
        target: user, metadata: { via: "invitation", invited_by_id: invited_by_id })

      # Mark invitation as accepted
      update!(accepted_at: Time.current)
    end

    true
  end

  def resend!
    return false if accepted?

    update!(expires_at: 7.days.from_now)
    true
  end

  private

  def generate_token
    return if token.present?

    self.token = SecureRandom.urlsafe_base64(32)
  end

  def set_expiration
    return if expires_at.present?

    self.expires_at = 7.days.from_now
  end
end
