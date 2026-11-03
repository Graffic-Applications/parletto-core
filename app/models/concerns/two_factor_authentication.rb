# Two-factor sign-in with an authenticator app (PCORE-271).
#
# Setup stores a new secret (encrypted) without turning anything on; the
# member confirms it with a code from their app, which sets otp_enabled_at
# and hands back ten recovery codes, shown once. Only SHA-256 digests of the
# recovery codes are kept, salted with the user's id. Each code from the app
# or the recovery list works once.
module TwoFactorAuthentication
  extend ActiveSupport::Concern

  OTP_ISSUER = "Parletto".freeze
  RECOVERY_CODE_COUNT = 10
  # One 30-second step either side, for clocks that are slightly off
  OTP_DRIFT = 30
  RECOVERY_CODE_ALPHABET = [ *"a".."z", *"2".."7" ].freeze

  included do
    encrypts :otp_secret
    serialize :otp_recovery_code_digests, coder: JSON, type: Array
  end

  def two_factor_enabled?
    otp_enabled_at.present?
  end

  # Members of an organization that requires two-factor sign-in (PCORE-276)
  # can't use it until theirs is on
  def two_factor_missing_for?(organization)
    organization.require_two_factor? && !two_factor_enabled?
  end

  def recovery_codes_remaining
    two_factor_enabled? ? otp_recovery_code_digests.size : 0
  end

  # A new secret for the settings page to show. Does nothing to an account
  # that already has two-factor sign-in on.
  def start_two_factor_setup!
    raise ArgumentError, "two-factor sign-in is already on" if two_factor_enabled?

    update!(otp_secret: ROTP::Base32.random, otp_last_used_at: nil, otp_recovery_code_digests: [])
  end

  def otp_provisioning_uri
    totp.provisioning_uri(email)
  end

  # Turns two-factor sign-in on if the code matches the pending secret.
  # Returns the plaintext recovery codes, or nil for a wrong code.
  def enable_two_factor!(code)
    return nil if two_factor_enabled? || otp_secret.blank?

    with_lock do
      next nil unless accept_otp_code(code)

      codes = Array.new(RECOVERY_CODE_COUNT) { generate_recovery_code }
      update!(otp_enabled_at: Time.current, otp_recovery_code_digests: codes.map { |c| recovery_code_digest(c) })
      codes
    end
  end

  def disable_two_factor!
    update!(otp_secret: nil, otp_enabled_at: nil, otp_last_used_at: nil, otp_recovery_code_digests: [])
  end

  # True for a current code from the app or an unused recovery code. Either
  # is used up by a successful check.
  def verify_two_factor!(code)
    return false unless two_factor_enabled?

    code = code.to_s.gsub(/\s/, "")
    return false if code.blank?

    with_lock do
      code.match?(/\A\d{6}\z/) ? accept_otp_code(code) : accept_recovery_code(code)
    end
  end

  private

  def totp
    ROTP::TOTP.new(otp_secret, issuer: OTP_ISSUER)
  end

  # Rejects a code from the same or an earlier step than the last one
  # accepted, so a code seen over someone's shoulder can't be replayed.
  def accept_otp_code(code)
    code = code.to_s.gsub(/\s/, "")
    return false unless code.match?(/\A\d{6}\z/)

    accepted_at = totp.verify(code, drift_behind: OTP_DRIFT, drift_ahead: OTP_DRIFT, after: otp_last_used_at)
    return false unless accepted_at

    update!(otp_last_used_at: accepted_at)
    true
  rescue ActiveRecord::Encryption::Errors::Decryption
    # The encryption keys changed (see config/initializers/active_record_encryption.rb);
    # recovery codes still work.
    false
  end

  def accept_recovery_code(code)
    digest = recovery_code_digest(code)
    match = otp_recovery_code_digests.find { |d| ActiveSupport::SecurityUtils.secure_compare(d, digest) }
    return false unless match

    update!(otp_recovery_code_digests: otp_recovery_code_digests - [ match ])
    true
  end

  # Ten lowercase base32 characters, shown as xxxxx-xxxxx
  def generate_recovery_code
    SecureRandom.alphanumeric(10, chars: RECOVERY_CODE_ALPHABET).insert(5, "-")
  end

  def recovery_code_digest(code)
    normalized = code.to_s.downcase.gsub(/[^a-z0-9]/, "")
    OpenSSL::Digest::SHA256.hexdigest("#{id}:#{normalized}")
  end
end
