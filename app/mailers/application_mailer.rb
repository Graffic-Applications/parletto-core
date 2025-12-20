class ApplicationMailer < ActionMailer::Base
  default from: Rails.application.credentials.dig(:smtp, :from_email) || "noreply@example.com"
  layout "mailer"
end
