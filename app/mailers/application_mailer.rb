class ApplicationMailer < ActionMailer::Base
  NOT_CONFIGURED_MESSAGE = "Email is not configured on this server.".freeze

  default from: SmtpSettings.new.from_address
  layout "mailer"

  # False in production when no SMTP server is configured (see production.rb).
  # Mail is then not delivered, and screens that send it say so instead.
  def self.configured?
    Rails.configuration.x.mail_configured != false
  end
end
