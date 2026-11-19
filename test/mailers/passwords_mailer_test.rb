require "test_helper"

class PasswordsMailerTest < ActionMailer::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-passwords-mailer@example.com", "Test User One")
  end

  test "should send password reset email" do
    email = PasswordsMailer.reset(@user)

    assert_emails 1 do
      email.deliver_now
    end

    assert_equal [ @user.email ], email.to
    assert_equal "Reset your password", email.subject
  end

  test "should include reset link in email body" do
    email = PasswordsMailer.reset(@user)
    email.deliver_now

    # Email should contain reset link (exact format depends on view)
    # Check both HTML and text parts since ActionMailer sends multipart emails
    html_body = email.html_part ? email.html_part.body.to_s : ""
    text_body = email.text_part ? email.text_part.body.to_s : ""
    combined_body = html_body + text_body

    assert combined_body.present?, "Email body should not be empty"
    assert_includes combined_body, "password", "Email should contain password reset link"
  end

  test "the plain-text part says what the link is for and what to do if you didn't ask" do
    text = PasswordsMailer.reset(@user).text_part.body.to_s

    assert_match %r{^http://\S+/passwords/\S+/edit$}, text
    assert_includes text, "Parletto account"
    assert_includes text, "This link will expire in 15 minutes."
    assert_includes text, "If you didn't request a password reset, you can safely ignore this email."
  end
end
