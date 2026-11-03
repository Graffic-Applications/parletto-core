require "test_helper"

class PasswordsControllerTest < ActionDispatch::IntegrationTest
  setup { @user = User.take }

  test "new" do
    get new_password_path
    assert_response :success
  end

  test "create" do
    post passwords_path, params: { email_address: @user.email }
    assert_enqueued_email_with PasswordsMailer, :reset, args: [ @user ]
    assert_redirected_to new_session_path

    follow_redirect!
    assert_notice "Password reset instructions sent"
  end

  test "create for an unknown user redirects but sends no mail" do
    post passwords_path, params: { email_address: "missing-user@example.com" }
    assert_enqueued_emails 0
    assert_redirected_to new_session_path

    follow_redirect!
    assert_notice "Password reset instructions sent"
  end

  test "create without SMTP configured says so and sends no mail" do
    with_mail_not_configured do
      post passwords_path, params: { email_address: @user.email }
    end
    assert_enqueued_emails 0
    assert_redirected_to new_password_path

    follow_redirect!
    assert_alert "Email is not configured on this server"
  end

  test "create (json) without SMTP configured returns the reason" do
    with_mail_not_configured do
      post passwords_path, params: { email_address: @user.email }, as: :json
    end
    assert_enqueued_emails 0
    assert_response :unprocessable_entity

    body = JSON.parse(response.body)
    assert_equal false, body["success"]
    assert_match "Email is not configured on this server", body["errors"].first
  end

  test "edit" do
    token = @user.password_reset_token
    get edit_password_path(token)
    assert_response :success
  end

  test "edit with invalid password reset token" do
    get edit_password_path("invalid token")
    assert_redirected_to new_password_path

    follow_redirect!
    assert_alert "Password reset link is invalid or has expired."
  end

  test "update" do
    token = @user.password_reset_token
    assert_changes -> { @user.reload.password_digest } do
      put password_path(token), params: { password: "new-secret-1", password_confirmation: "new-secret-1" }
      assert_redirected_to new_session_path
    end

    follow_redirect!
    assert_notice "Password has been reset."
  end

  test "update with non matching passwords" do
    token = @user.password_reset_token
    assert_no_changes -> { @user.reload.password_digest } do
      put password_path(token), params: { password: "no", password_confirmation: "match" }
      assert_redirected_to edit_password_path(token)
    end

    follow_redirect!
    assert_alert "Password confirmation doesn"
  end

  # PCORE-278
  test "update (json) refuses a password shorter than 8 characters or commonly used" do
    token = @user.password_reset_token
    %w[seven-7 password1].each do |weak|
      assert_no_changes -> { @user.reload.password_digest } do
        put password_path(token), params: { password: weak, password_confirmation: weak }, as: :json
        assert_response :unprocessable_entity
      end

      assert_equal [ "Password must be at least 8 characters and not a commonly used password" ], response.parsed_body["errors"]
    end
  end

  test "update (json) accepts an uncommon 8-character password" do
    token = @user.password_reset_token
    put password_path(token), params: { password: "eight-88", password_confirmation: "eight-88" }, as: :json

    assert_response :success
    assert @user.reload.authenticate("eight-88")
  end

  test "update (json) refuses a blank password" do
    token = @user.password_reset_token
    session_count = @user.sessions.count
    assert_no_changes -> { @user.reload.password_digest } do
      put password_path(token), params: { password: "", password_confirmation: "" }, as: :json
      assert_response :unprocessable_entity
    end

    assert_includes response.parsed_body["errors"], "Password can't be blank"
    assert_equal session_count, @user.sessions.count
  end

  test "update (json) returns success and does not redirect" do
    token = @user.password_reset_token
    assert_changes -> { @user.reload.password_digest } do
      put password_path(token),
        params: { password: "new-password", password_confirmation: "new-password" },
        as: :json
      assert_response :success
    end

    body = JSON.parse(response.body)
    assert_equal true, body["success"]
    assert_equal "Password has been reset.", body["message"]
    assert_equal new_session_path, body["redirect_url"]
  end

  test "update (json) with non matching passwords returns errors" do
    token = @user.password_reset_token
    assert_no_changes -> { @user.reload.password_digest } do
      put password_path(token),
        params: { password: "no", password_confirmation: "match" },
        as: :json
      assert_response :unprocessable_entity
    end

    body = JSON.parse(response.body)
    assert_equal false, body["success"]
    assert body["errors"].present?
  end

  private
    def assert_notice(text)
      assert_select "body[data-toast-notice-value*='#{text}']", minimum: 1
    end

    def assert_alert(text)
      assert_select "body[data-toast-alert-value*='#{text}']", minimum: 1
    end
end
