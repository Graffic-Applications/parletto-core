require "base64"
require "openssl"
require "json"

class AssetCookieService
  COOKIE_NAME = "parletto_assets"
  ALGORITHM = "HS256"

  class Error < StandardError; end
  class InvalidToken < Error; end
  class ExpiredToken < Error; end
  class Misconfigured < Error; end

  def self.cookie_name
    COOKIE_NAME
  end

  # With a session, the token stops working for files and icons (asset_access) once
  # that session is signed out, even if a copy of the cookie survives.
  def self.issue_for_user(user:, session: nil, expires_in: 24.hours, now: Time.current)
    secret = secret!

    org_ids = user_organization_ids(user)
    payload = {
      "alg" => ALGORITHM,
      "user_id" => user.id,
      "org_ids" => org_ids,
      "iat" => now.to_i,
      "exp" => (now + expires_in).to_i
    }
    payload["session_id"] = session.id if session

    payload_b64 = Base64.urlsafe_encode64(payload.to_json, padding: false)
    signature = sign(payload_b64, secret: secret)

    "#{payload_b64}.#{signature}"
  end

  def self.verify!(token, now: Time.current)
    secret = secret!
    payload = decode_and_verify_payload(token, secret: secret)

    exp = payload.fetch("exp")
    raise ExpiredToken, "Token expired" if exp.to_i < now.to_i

    payload
  end

  def self.cookie_domain
    Rails.application.credentials.dig(:asset_cookie, :domain)
  end

  # On sign-out and account deletion. The domain has to match the one the
  # cookie was set with, or the browser keeps it.
  def self.delete_cookie(cookies)
    options = { path: "/" }
    options[:domain] = cookie_domain if cookie_domain.present?
    cookies.delete(COOKIE_NAME, options)
  end

  def self.cdn_host
    Rails.application.credentials.dig(:asset_cookie, :cdn_host)
  end

  # True when the assets CDN cookie can be issued (asset_cookie.secret is set).
  def self.configured?
    Rails.application.credentials.dig(:asset_cookie, :secret).present?
  end

  def self.secret!
    secret = Rails.application.credentials.dig(:asset_cookie, :secret)
    raise Misconfigured, "Missing credentials asset_cookie.secret" if secret.blank?
    secret
  end

  def self.user_organization_ids(user)
    if user.respond_to?(:organizations)
      user.organizations.pluck(:id)
    elsif user.respond_to?(:organization_ids)
      user.organization_ids
    else
      []
    end
  end

  def self.decode_and_verify_payload(token, secret:)
    payload_b64, signature = token.to_s.split(".", 2)
    raise InvalidToken, "Malformed token" if payload_b64.blank? || signature.blank?

    expected = sign(payload_b64, secret: secret)
    unless secure_compare(signature, expected)
      raise InvalidToken, "Invalid signature"
    end

    json = Base64.urlsafe_decode64(payload_b64)
    payload = JSON.parse(json)
    payload
  rescue ArgumentError, JSON::ParserError => e
    raise InvalidToken, "Invalid token encoding: #{e.class}"
  end

  def self.sign(payload_b64, secret:)
    Base64.urlsafe_encode64(OpenSSL::HMAC.digest("SHA256", secret, payload_b64), padding: false)
  end

  # Constant-time string comparison to avoid timing attacks.
  def self.secure_compare(a, b)
    ActiveSupport::SecurityUtils.secure_compare(a.to_s, b.to_s)
  rescue StandardError
    false
  end
end
