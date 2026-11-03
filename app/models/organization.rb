class Organization < ApplicationRecord
  has_many :organization_memberships, dependent: :destroy
  has_many :users, through: :organization_memberships
  has_many :organization_invitations, dependent: :destroy
  # Before channels, which they belong to (PCORE-229)
  has_many :incoming_webhooks, dependent: :destroy
  has_many :outgoing_webhooks, dependent: :destroy
  has_many :join_links, class_name: "OrganizationJoinLink", dependent: :delete_all
  has_many :channels, dependent: :destroy
  # After channels, so the messages and reactions of each bot's user are gone
  # when it is destroyed with the bot (PCORE-254)
  has_many :bots, dependent: :destroy
  has_many :user_groups, dependent: :destroy
  has_many :sidebar_sections, dependent: :destroy
  # Their images are purged with them (PCORE-239)
  has_many :custom_emojis, dependent: :destroy
  # PCORE-233
  has_many :audit_events, dependent: :delete_all

  has_one_attached :icon

  # Owners pick one in Settings → Details (PCORE-249); nil keeps messages
  # forever. DeleteExpiredMessagesJob deletes older ones every night.
  MESSAGE_RETENTION_DAYS = [ 30, 90, 365 ].freeze

  validates :name, presence: true, length: { minimum: 2, maximum: 100 }
  validates :slug, presence: true, uniqueness: true, format: { with: /\A[a-z0-9-]+\z/, message: "can only contain lowercase letters, numbers, and hyphens" }
  validates :message_retention_days, inclusion: { in: MESSAGE_RETENTION_DAYS, message: "must be 30, 90 or 365 days, or empty to keep messages forever" }, allow_nil: true

  before_validation :generate_slug, on: :create
  after_create :create_general_channel

  scope :for_user, ->(user) { joins(:organization_memberships).where(organization_memberships: { user: user }) }

  # Only this organization's memberships count, so a user who owns several
  # organizations is still one owner here (PCORE-183)
  def owners
    User.where(id: organization_memberships.owners.select(:user_id))
  end

  def members
    User.where(id: organization_memberships.members.select(:user_id))
  end

  # Ids of the guests (PCORE-252), for the Guest badge. Memoized, so one
  # query per request however many messages are presented.
  def guest_user_ids
    @guest_user_ids ||= organization_memberships.guests.pluck(:user_id).to_set
  end

  def pending_invitations
    organization_invitations.where(accepted_at: nil).where("expires_at > ?", Time.current)
  end

  def expired_invitations
    organization_invitations.where(accepted_at: nil).where("expires_at < ?", Time.current)
  end

  private

  def generate_slug
    return if slug.present?
    return unless name.present?

    base_slug = name.downcase.gsub(/[^a-z0-9\s]/, "").gsub(/\s+/, "-")
    self.slug = base_slug

    # Ensure uniqueness
    counter = 1
    while Organization.exists?(slug: self.slug)
      self.slug = "#{base_slug}-#{counter}"
      counter += 1
    end
  end

  def create_general_channel
    general_channel = channels.create!(name: "General")

    # Add all organization members to the General channel
    # Note: This will be empty initially since membership is created after organization
    # The membership will be added when the user joins the organization
    users.each do |user|
      general_channel.channel_memberships.create!(user: user)
    end
  end
end
