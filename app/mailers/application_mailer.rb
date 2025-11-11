class ApplicationMailer < ActionMailer::Base
  default from: Rails.application.credentials.dig(:smtp, :from_email) || "team@app.parletto.com"
  layout "mailer"
end
