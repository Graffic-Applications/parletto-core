class User < ApplicationRecord
  has_secure_password

  # The token is signed, not encrypted, so its payload is readable. Embed the
  # bcrypt salt rather than password_digest: it still changes with every new
  # password (invalidating old links) but carries no crackable hash.
  generates_token_for :password_reset, expires_in: 15.minutes do
    password_salt
  end

  # Use r2_user_photos service if configured, otherwise use default service
  # Check if the service is properly configured before using it
  if defined?(Rails) && Rails.application.credentials.dig(:r2_user_photos, :bucket).present?
    has_one_attached :photo, service: :r2_user_photos
  else
    has_one_attached :photo
  end

  has_many :sessions, dependent: :destroy
  has_many :messages, dependent: :destroy
  has_many :channel_memberships, dependent: :destroy
  has_many :channels, through: :channel_memberships
  has_many :organization_memberships, dependent: :destroy
  has_many :organizations, through: :organization_memberships
  belongs_to :last_organization, class_name: "Organization", optional: true
  has_many :sent_invitations, class_name: "OrganizationInvitation", foreign_key: "invited_by_id", dependent: :destroy
  has_many :mentions, dependent: :destroy
  has_many :pins, foreign_key: :pinned_by_id, dependent: :destroy
  has_many :messages_mentioned_in, through: :mentions, source: :message

  validates :name, presence: true, length: { minimum: 2, maximum: 50 }
  validates :email, presence: true, uniqueness: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :password, presence: true, length: { minimum: 6 }, on: :create
  # Changing the password from settings needs the sign-up minimum too.
  validates :password, length: { minimum: 6 }, allow_nil: true, on: :settings
  validates :password_confirmation, presence: true, on: :create

  normalizes :email, with: ->(e) { e.strip.downcase }

  # Get unread counts for all channels this user is a member of
  # Excludes muted channels (muted channels don't show badges)
  def unread_counts_for_channels
    current_channel_memberships.includes(:channel).each_with_object({}) do |membership, counts|
      # Only include non-muted channels in the counts
      unless membership.muted
        counts[membership.channel.id] = membership.unread_count
      end
    end
  end

  # Get unread counts grouped by organization
  # Excludes muted channels (muted channels don't contribute to organization badges)
  def unread_counts_for_organizations
    current_channel_memberships
      .includes(channel: :organization)
      .each_with_object({}) do |membership, org_counts|
        # Only include non-muted channels in the organization counts
        unless membership.muted
          org_id = membership.channel.organization_id
          org_counts[org_id] = (org_counts[org_id] || 0) + membership.unread_count
        end
      end
  end

  # Channel memberships in organizations the user still belongs to. Removal
  # from an organization keeps the channel memberships, so counts and other
  # per-channel data sent to the user must go through this.
  def current_channel_memberships
    channel_memberships.joins(:channel)
      .where(channels: { organization_id: organization_memberships.select(:organization_id) })
  end

  # Ensure user is a member of a channel
  def ensure_membership_in(channel)
    channel_memberships.find_or_create_by(channel: channel)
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
