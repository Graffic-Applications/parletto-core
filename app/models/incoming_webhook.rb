# A secret URL that posts plain text into one channel (PCORE-229), for
# scripts, CI and monitoring. Owners (shown as admins) create and revoke them
# in Organization Settings. Only a SHA-256 digest of the token is stored: the
# full URL is shown once, at creation, and never again.
#
# A message it posts is stored with the creator as user (messages.user_id is
# required everywhere) and the webhook's name as app_name. MessagePresenter
# shows it as that app, with no user, so it is nobody's own message.
class IncomingWebhook < ApplicationRecord
  TOKEN_BYTES = 32
  MAX_NAME_LENGTH = 80

  belongs_to :organization
  belongs_to :channel
  belongs_to :created_by, class_name: "User"

  validates :name, presence: true, length: { maximum: MAX_NAME_LENGTH }
  validates :token_digest, presence: true, uniqueness: true
  validate :channel_postable

  before_validation { self.name = name.to_s.squish }

  # The plain token, set only on the instance that generated it
  attr_reader :token

  def self.digest(token)
    OpenSSL::Digest::SHA256.hexdigest(token.to_s)
  end

  # The webhook for +token+, or nil. The digest is looked up by index and then
  # compared in constant time.
  def self.find_by_token(token)
    return nil if token.blank?

    digest = digest(token)
    webhook = find_by(token_digest: digest)
    webhook if webhook && ActiveSupport::SecurityUtils.secure_compare(webhook.token_digest, digest)
  end

  def generate_token
    @token = SecureRandom.urlsafe_base64(TOKEN_BYTES)
    self.token_digest = self.class.digest(@token)
    @token
  end

  # Whether it can post now: its channel is neither archived nor deleted
  def active?
    channel.present? && !channel.deleted? && !channel.archived?
  end

  # Posts +text+ as a plain-text message. The text is HTML-escaped, so
  # nothing in it is markup, and mentions aren't expanded (no @channel pings).
  # Returns the message, saved or with errors.
  def post!(text)
    message = channel.messages.build(user: created_by, app_name: name, content: self.class.html_for(text))
    return message unless message.save

    touch(:last_used_at)
    LinkPreviewJob.enqueue_for(message)
    MessageNotificationService.broadcast(message: message, organization: organization)
    message
  end

  # Escaped, with line breaks as <br> the way the composer stores them
  def self.html_for(text)
    lines = text.to_s.gsub("\r\n", "\n").split("\n", -1)
    "<div>#{lines.map { |line| ERB::Util.html_escape(line) }.join("<br>")}</div>"
  end

  private

  def channel_postable
    return if channel.nil?

    errors.add(:channel, "must be in this organization") unless channel.organization_id == organization_id
    errors.add(:channel, "can't be a direct message") if channel.dm?
    errors.add(:channel, "is archived or deleted") if channel.deleted? || channel.archived?
  end
end
