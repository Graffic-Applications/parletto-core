require "test_helper"

class SmtpSettingsTest < ActiveSupport::TestCase
  CREDENTIALS = {
    smtp: {
      user_name: "apikey",
      password: "credentials-secret",
      address: "smtp.credentials.example",
      port: 2525,
      authentication: "login",
      from_email: "team@credentials.example"
    }
  }.freeze

  ENV_VARS = {
    "SMTP_ADDRESS" => "smtp.env.example",
    "SMTP_PORT" => "465",
    "SMTP_USERNAME" => "env-user",
    "SMTP_PASSWORD" => "env-secret",
    "SMTP_AUTHENTICATION" => "cram_md5",
    "SMTP_FROM" => "chat@env.example"
  }.freeze

  test "is not configured with neither environment variables nor credentials" do
    smtp = SmtpSettings.new(env: {}, credentials: {})

    assert_not smtp.configured?
    assert_nil smtp.settings
    assert_equal "noreply@example.com", smtp.from_address
  end

  test "does not fall back to SendGrid when nothing is configured" do
    smtp = SmtpSettings.new(env: { "SMTP_PASSWORD" => "orphan" }, credentials: { smtp: { from_email: "a@b.example" } })

    assert_not smtp.configured?
  end

  test "reads every setting from environment variables" do
    smtp = SmtpSettings.new(env: ENV_VARS, credentials: {})

    assert smtp.configured?
    assert_equal({
      address: "smtp.env.example",
      port: 465,
      user_name: "env-user",
      password: "env-secret",
      authentication: :cram_md5,
      enable_starttls_auto: true
    }, smtp.settings)
    assert_equal "chat@env.example", smtp.from_address
  end

  test "environment variables take precedence over credentials" do
    smtp = SmtpSettings.new(env: ENV_VARS, credentials: CREDENTIALS)

    assert_equal "smtp.env.example", smtp.settings[:address]
    assert_equal 465, smtp.settings[:port]
    assert_equal "env-user", smtp.settings[:user_name]
    assert_equal "env-secret", smtp.settings[:password]
    assert_equal :cram_md5, smtp.settings[:authentication]
    assert_equal "chat@env.example", smtp.from_address
  end

  test "falls back to credentials per setting" do
    smtp = SmtpSettings.new(env: { "SMTP_PASSWORD" => "rotated" }, credentials: CREDENTIALS)

    assert_equal "smtp.credentials.example", smtp.settings[:address]
    assert_equal 2525, smtp.settings[:port]
    assert_equal "apikey", smtp.settings[:user_name]
    assert_equal "rotated", smtp.settings[:password]
    assert_equal "team@credentials.example", smtp.from_address
  end

  test "blank environment variables are ignored" do
    smtp = SmtpSettings.new(env: { "SMTP_ADDRESS" => "", "SMTP_FROM" => "" }, credentials: CREDENTIALS)

    assert_equal "smtp.credentials.example", smtp.settings[:address]
    assert_equal "team@credentials.example", smtp.from_address
  end

  test "credentials with only a user name and password keep the SendGrid defaults" do
    smtp = SmtpSettings.new(env: {}, credentials: { smtp: { user_name: "apikey", password: "SG.key" } })

    assert_equal({
      address: "smtp.sendgrid.net",
      port: 587,
      user_name: "apikey",
      password: "SG.key",
      authentication: :plain,
      enable_starttls_auto: true
    }, smtp.settings)
  end

  test "a server without a user name gets no authentication" do
    smtp = SmtpSettings.new(env: { "SMTP_ADDRESS" => "mail.internal" }, credentials: {})

    assert_equal({ address: "mail.internal", port: 587, enable_starttls_auto: true }, smtp.settings)
  end

  test "SMTP_USERNAME defaults authentication to plain" do
    smtp = SmtpSettings.new(env: { "SMTP_ADDRESS" => "mail.example", "SMTP_USERNAME" => "me" }, credentials: {})

    assert_equal :plain, smtp.settings[:authentication]
  end
end
