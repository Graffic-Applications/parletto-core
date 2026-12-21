class Organization < ApplicationRecord
  has_many :organization_memberships, dependent: :destroy
  has_many :users, through: :organization_memberships
  has_many :organization_invitations, dependent: :destroy
  # Before channels, which they belong to
  has_many :incoming_webhooks, dependent: :destroy
  has_many :outgoing_webhooks, dependent: :destroy
  has_many :join_links, class_name: "OrganizationJoinLink", dependent: :delete_all
  # Before its channels, whose messages they point at
  has_many :content_reports, dependent: :delete_all
  has_many :channels, dependent: :destroy
  has_many :drafts, dependent: :delete_all
  # After channels, so the messages and reactions of each bot's user are gone
  # when it is destroyed with the bot
  has_many :bots, dependent: :destroy
  has_many :user_groups, dependent: :destroy
  has_many :sidebar_sections, dependent: :destroy
  # Their images are purged with them
  has_many :custom_emojis, dependent: :destroy
  has_many :audit_events, dependent: :delete_all
  # "Send feedback" sent while it was open; kept, without it, when it goes
  has_many :feedback_items, dependent: :nullify
  has_many :get_started_steps, class_name: "OrganizationGetStartedStep", dependent: :delete_all

  has_one_attached :icon

  # Owners pick one in Settings → Details; nil keeps messages
  # forever. DeleteExpiredMessagesJob deletes older ones every night.
  MESSAGE_RETENTION_DAYS = [ 30, 90, 365 ].freeze
  # Owners write it in Settings → Details; blank turns it off
  WELCOME_MESSAGE_MAX_LENGTH = 2000

  validates :name, presence: true, length: { minimum: 2, maximum: 100 }
  validates :slug, presence: true, uniqueness: true, format: { with: /\A[a-z0-9-]+\z/, message: "can only contain lowercase letters, numbers, and hyphens" }
  normalizes :welcome_message, with: ->(message) { message.strip.presence }
  validates :welcome_message, length: { maximum: WELCOME_MESSAGE_MAX_LENGTH }
  validates :message_retention_days, inclusion: { in: MESSAGE_RETENTION_DAYS, message: "must be 30, 90 or 365 days, or empty to keep messages forever" }, allow_nil: true

  before_validation :generate_slug, on: :create
  before_save :track_welcome_message, if: :will_save_change_to_welcome_message?
  after_create :create_general_channel
  after_update_commit :broadcast_organizations_changed, if: -> { saved_changes.keys.intersect?(SWITCHER_ATTRIBUTES) }

  # What the organizations list (Api::V1::OrganizationsController#index)
  # shows of it; the icon is an attachment, whose upload calls
  # broadcast_organizations_changed itself
  SWITCHER_ATTRIBUTES = %w[name description welcome_message require_two_factor join_messages_enabled link_previews_enabled].freeze

  scope :for_user, ->(user) { joins(:organization_memberships).where(organization_memberships: { user: user }) }

  # The owner's note shown once to people who join, or nil when off.
  # Only people who joined after it was turned on and haven't dismissed it get
  # the card on the dashboard; owners only see it in Settings → Details.
  def welcome_message_for(membership)
    return if welcome_message.nil? || membership.nil? || membership.owner?
    return if membership.welcome_message_dismissed_at
    return if welcome_message_set_at.nil? || membership.created_at < welcome_message_set_at

    welcome_message
  end

  # Only this organization's memberships count, so a user who owns several
  # organizations is still one owner here
  def owners
    User.where(id: organization_memberships.owners.select(:user_id))
  end

  def members
    User.where(id: organization_memberships.members.select(:user_id))
  end

  # Ids of the guests, for the Guest badge. Memoized, so one
  # query per request however many messages are presented.
  def guest_user_ids
    @guest_user_ids ||= organization_memberships.guests.pluck(:user_id).to_set
  end

  # Bytes of the files uploaded to this organization, for an UploadPolicy
  # (PCORE-703): message attachments, images and voice clips, Files page and
  # shared files, bots' files, pending uploads not yet in a message
  # included, all stored by OrganizationFileUpload under
  # organizations/{id}/files/. Profile photos, the icon, custom emoji and
  # link preview images are elsewhere and not counted. One SUM over
  # active_storage_blobs with a LIKE on the key, which no index serves, so
  # a policy that asks on every upload may want to cache it.
  def stored_bytes
    ActiveStorage::Blob.where("key LIKE ?", "organizations/#{id}/files/%").sum(:byte_size)
  end

  def pending_invitations
    organization_invitations.where(accepted_at: nil).where("expires_at > ?", Time.current)
  end

  def expired_invitations
    organization_invitations.where(accepted_at: nil).where("expires_at < ?", Time.current)
  end

  # Every member's open tabs and devices refetch the organizations switcher
  def broadcast_organizations_changed
    MembershipBroadcast.organizations_changed(organization_memberships.select(:user_id), organization_id: id)
  end

  private

  # Turning the message on starts the clock; editing it keeps the time, so
  # someone who joined in between still gets the fixed-up text
  def track_welcome_message
    if welcome_message.nil?
      self.welcome_message_set_at = nil
    elsif welcome_message_in_database.nil?
      self.welcome_message_set_at = Time.current
    end
  end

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
