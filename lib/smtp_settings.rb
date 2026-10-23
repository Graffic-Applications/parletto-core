# Resolves Action Mailer SMTP settings for production.
#
# Each setting comes from an SMTP_* environment variable first, then from the
# smtp section of the encrypted credentials. Self-hosters running docker compose
# can use environment variables; deployments that keep SMTP in credentials work
# as before, including the SendGrid defaults when the credentials leave out the
# address, port or authentication.
#
# When neither source names a server, settings returns nil and mail is not sent.
#
# config/environments/production.rb loads it with require_relative because
# autoloading is not set up yet at that point.
class SmtpSettings
  DEFAULT_FROM = "noreply@example.com".freeze

  def initialize(env: ENV, credentials: Rails.application.credentials)
    @env = env
    @smtp_credentials = credentials.dig(:smtp) || {}
  end

  def configured?
    address.present?
  end

  # Hash for config.action_mailer.smtp_settings, or nil when no server is set.
  def settings
    return unless configured?

    {
      address: address,
      port: Integer(value("SMTP_PORT", :port) || 587),
      user_name: user_name,
      password: value("SMTP_PASSWORD", :password),
      authentication: authentication,
      enable_starttls_auto: true
    }.compact
  end

  def from_address
    value("SMTP_FROM", :from_email) || DEFAULT_FROM
  end

  private

  def address
    value("SMTP_ADDRESS", :address) || (credentials_present? ? "smtp.sendgrid.net" : nil)
  end

  def user_name
    value("SMTP_USERNAME", :user_name)
  end

  # Plain authentication is the default when there is a user name to log in
  # with. A relay that needs no login gets no authentication.
  def authentication
    value("SMTP_AUTHENTICATION", :authentication)&.to_sym || (user_name ? :plain : nil)
  end

  # Credentials with an smtp user name predate SMTP_* variables and relied on
  # SendGrid as the default server.
  def credentials_present?
    @smtp_credentials[:user_name].present?
  end

  def value(env_key, credentials_key)
    @env[env_key].presence || @smtp_credentials[credentials_key].presence&.to_s
  end
end
