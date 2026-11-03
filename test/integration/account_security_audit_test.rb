require "test_helper"
require "rake"

# Turning two-factor sign-in on or off and changing the password go in the
# audit log of every organization the user is in at that moment (PCORE-282)
class AccountSecurityAuditTest < ActionDispatch::IntegrationTest
  setup do
    @user = users(:one)
    @user.organization_memberships.create!(organization: organizations(:two), role: "member")
    @organizations = [ organizations(:one), organizations(:two) ]
  end

  def totp
    ROTP::TOTP.new(@user.reload.otp_secret)
  end

  def enable_two_factor
    @user.start_two_factor_setup!
    @user.enable_two_factor!(totp.now)
  end

  def account_events
    AuditEvent.where(action: %w[two_factor_enabled two_factor_disabled password_changed]).order(:id)
  end

  def assert_one_event_per_organization(action, metadata)
    events = account_events.to_a
    assert_equal @organizations.map(&:id).sort, events.map(&:organization_id).sort
    events.each do |event|
      assert_equal action, event.action
      assert_equal @user, event.actor
      assert_nil event.target
      assert_equal metadata, event.metadata
    end
  end

  test "turning two-factor sign-in on records it in each of the user's organizations" do
    log_in_as(@user)
    post "/api/v1/users/current/two_factor/setup", as: :json

    post "/api/v1/users/current/two_factor", params: { otp_code: totp.now, current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert_one_event_per_organization("two_factor_enabled", {})
  end

  test "a wrong code when turning it on records nothing" do
    log_in_as(@user)
    post "/api/v1/users/current/two_factor/setup", as: :json

    post "/api/v1/users/current/two_factor", params: { otp_code: "000000", current_password: "parletto-demo-42" }, as: :json

    assert_response :unprocessable_entity
    assert_empty account_events
  end

  test "turning it off in settings records it in each organization" do
    log_in_as(@user)
    enable_two_factor
    travel 30.seconds

    delete "/api/v1/users/current/two_factor", params: { otp_code: totp.now }, as: :json

    assert_response :success
    assert_one_event_per_organization("two_factor_disabled", {})
  end

  test "a wrong code when turning it off records nothing" do
    log_in_as(@user)
    enable_two_factor

    delete "/api/v1/users/current/two_factor", params: { otp_code: "000000" }, as: :json

    assert_response :unprocessable_entity
    assert_empty account_events
  end

  test "the operator reset records it with by: operator" do
    enable_two_factor
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:two_factor:reset")

    capture_io do
      Rake::Task["parletto:two_factor:reset"].reenable
      Rake::Task["parletto:two_factor:reset"].invoke(@user.email)
    end

    assert_not @user.reload.two_factor_enabled?
    assert_one_event_per_organization("two_factor_disabled", { "by" => "operator" })
  end

  test "a password change through the API records via: settings" do
    log_in_as(@user)

    patch "/api/v1/users/current",
      params: { password: "new-secret-12", password_confirmation: "new-secret-12", current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert_one_event_per_organization("password_changed", { "via" => "settings" })
  end

  test "a password change on the settings page records via: settings" do
    log_in_as(@user)

    patch user_settings_path,
      params: { current_password: "parletto-demo-42", user: { password: "new-secret-12", password_confirmation: "new-secret-12" } }, as: :json

    assert_response :success
    assert_one_event_per_organization("password_changed", { "via" => "settings" })
  end

  test "a profile change without a new password records nothing" do
    log_in_as(@user)

    patch "/api/v1/users/current", params: { name: "Renamed", password: "", password_confirmation: "" }, as: :json

    assert_response :success
    assert_empty account_events
  end

  test "a password reset records via: reset" do
    put password_path(@user.password_reset_token), params: { password: "new-secret-12", password_confirmation: "new-secret-12" }, as: :json

    assert_response :success
    assert_one_event_per_organization("password_changed", { "via" => "reset" })
  end

  test "a password too weak to save records nothing, in settings or by reset" do
    log_in_as(@user)

    patch "/api/v1/users/current",
      params: { password: "password", password_confirmation: "password", current_password: "parletto-demo-42" }, as: :json
    assert_response :unprocessable_entity

    put password_path(@user.password_reset_token), params: { password: "password", password_confirmation: "password" }, as: :json
    assert_response :unprocessable_entity

    assert_empty account_events
  end

  test "a user in no organization records nothing and the change still works" do
    @user.organization_memberships.delete_all
    log_in_as(@user)
    post "/api/v1/users/current/two_factor/setup", as: :json

    post "/api/v1/users/current/two_factor", params: { otp_code: totp.now, current_password: "parletto-demo-42" }, as: :json
    assert_response :success

    patch "/api/v1/users/current",
      params: { password: "new-secret-12", password_confirmation: "new-secret-12", current_password: "parletto-demo-42" }, as: :json
    assert_response :success

    assert_empty account_events
  end
end
