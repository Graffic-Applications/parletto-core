# A shareable invite link: anyone with the link can join the
# organization, until it expires, runs out of uses or an owner revokes it.
#
# Only the SHA-256 digest of the token is stored, so the link itself is only
# known right after it is created (#token). Lookups compare digests in
# constant time, and every check (expiry, uses, revoke) happens here, on the
# server.
class OrganizationJoinLink < ApplicationRecord
  EXPIRY_OPTIONS = {
    "1_day" => 1.day,
    "7_days" => 7.days,
    "30_days" => 30.days,
    "never" => nil
  }.freeze
  MAX_USES_LIMIT = 10_000
  INVALID_MESSAGE = "This invite link is no longer valid".freeze

  belongs_to :organization
  belongs_to :created_by, class_name: "User"

  # The raw token, only set on the instance that created the link
  attr_reader :token

  validates :token_digest, presence: true, uniqueness: true
  validates :max_uses, numericality: { only_integer: true, greater_than: 0, less_than_or_equal_to: MAX_USES_LIMIT }, allow_nil: true

  before_validation :generate_token, on: :create

  scope :not_revoked, -> { where(revoked_at: nil) }
  scope :usable, -> {
    not_revoked
      .where("expires_at IS NULL OR expires_at > ?", Time.current)
      .where("max_uses IS NULL OR uses_count < max_uses")
  }

  def self.digest(token)
    OpenSSL::Digest::SHA256.hexdigest(token.to_s)
  end

  # The link this token is for, usable or not, or nil.
  def self.find_by_token(token)
    return if token.blank? || token.to_s.length > 100

    digest = digest(token)
    link = find_by(token_digest: digest)
    link if link && ActiveSupport::SecurityUtils.secure_compare(link.token_digest, digest)
  end

  # The link this token is for, if it can still be used, or nil.
  def self.find_usable(token)
    link = find_by_token(token)
    link if link&.usable?
  end

  # expires_in is one of EXPIRY_OPTIONS' keys
  def self.expires_at_for(expires_in)
    raise ArgumentError, "expires_in must be one of #{EXPIRY_OPTIONS.keys.join(", ")}" unless EXPIRY_OPTIONS.key?(expires_in.to_s)

    EXPIRY_OPTIONS[expires_in.to_s]&.from_now
  end

  def revoked?
    revoked_at.present?
  end

  def expired?
    expires_at.present? && expires_at <= Time.current
  end

  def used_up?
    max_uses.present? && uses_count >= max_uses
  end

  def usable?
    !revoked? && !expired? && !used_up?
  end

  def status
    if revoked? then "revoked"
    elsif expired? then "expired"
    elsif used_up? then "used_up"
    else "active"
    end
  end

  def revoke!
    update!(revoked_at: Time.current) unless revoked?
  end

  # Adds the user to the organization as a member (the General channel comes
  # with the membership, as for an accepted invitation), posting "Bo joined
  # #General" in each channel they came into (JoinMessages). Returns :joined,
  # :already_member, or false when the link can no longer be used. A member
  # opening the link again does not use it up. Raises MembershipPolicy::Denied
  # when the organization can't take them, without using the link up.
  def join!(user)
    return :already_member if user.member_of?(organization)

    MembershipPolicy.check_add_member!(organization, user)
    transaction do
      # One conditional UPDATE, so concurrent joins never pass max_uses
      claimed = self.class.usable.where(id: id).update_all([ "uses_count = uses_count + 1, updated_at = ?", Time.current ])
      raise ActiveRecord::Rollback if claimed.zero?

      organization.organization_memberships.create!(user: user, role: "member")
      AuditEvent.record!(organization: organization, actor: user, action: "member_joined",
        target: user, metadata: { via: "link" })
    end
    reload
    return false unless user.member_of?(organization)

    JoinMessages.post_organization_join(user: user, organization: organization)
    WelcomeMessages.post_member_joined(user: user, organization: organization)
    :joined
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid
    # Joined at the same moment through another request
    user.member_of?(organization) ? :already_member : false
  end

  private

  def generate_token
    return if token_digest.present?

    @token = SecureRandom.urlsafe_base64(32)
    self.token_digest = self.class.digest(@token)
  end
end
