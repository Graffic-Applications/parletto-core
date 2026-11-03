require "test_helper"
require "minitest/mock"

# Two-factor sign-in with an authenticator app (PCORE-271)
class TwoFactorSignInTest < ActionDispatch::IntegrationTest
  setup do
    @user = users(:one)
  end

  def json_headers
    { "Accept" => "application/json" }
  end

  def totp(user = @user)
    ROTP::TOTP.new(user.reload.otp_secret)
  end

  # A code from a later 30-second step than the last one used, as an app
  # would show once the clock moves on
  def next_code(user = @user)
    travel 30.seconds
    totp(user).now
  end

  def enable_two_factor(user = @user)
    user.start_two_factor_setup!
    user.enable_two_factor!(totp(user).now)
  end

  def sign_in_with_password(user = @user, password: "parletto-demo-42")
    post session_path, params: { session: { email: user.email, password: password } }, headers: json_headers
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(controller, &block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    controller.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  # --- Settings ------------------------------------------------------------------

  test "setup, then turning it on with a code and the password returns ten recovery codes" do
    log_in_as(@user)

    post "/api/v1/users/current/two_factor/setup", as: :json
    assert_response :success
    body = response.parsed_body
    assert_equal @user.reload.otp_secret, body["secret"]
    assert_match %r{\Aotpauth://totp/Parletto:}, body["otpauth_uri"]
    assert_includes body["qr_svg"], "<svg"
    assert_not @user.two_factor_enabled?

    post "/api/v1/users/current/two_factor", params: { otp_code: totp.now, current_password: "parletto-demo-42" }, as: :json
    assert_response :success
    codes = response.parsed_body["recovery_codes"]
    assert_equal 10, codes.uniq.size
    assert @user.reload.two_factor_enabled?

    # Secret encrypted at rest, recovery codes stored as digests only
    raw = User.connection.select_one("SELECT otp_secret, otp_recovery_code_digests FROM users WHERE id = #{@user.id}")
    assert_not_includes raw["otp_secret"], @user.otp_secret
    codes.each { |code| assert_not_includes raw["otp_recovery_code_digests"], code }

    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "two_factor_enabled")
    assert_equal 10, response.parsed_body.dig("user", "recovery_codes_remaining")
  end

  test "turning it on needs the current password and a right code" do
    log_in_as(@user)
    post "/api/v1/users/current/two_factor/setup", as: :json

    post "/api/v1/users/current/two_factor", params: { otp_code: totp.now, current_password: "wrong" }, as: :json
    assert_response :unprocessable_entity
    assert_not @user.reload.two_factor_enabled?

    post "/api/v1/users/current/two_factor", params: { otp_code: "000000", current_password: "parletto-demo-42" }, as: :json
    assert_response :unprocessable_entity
    assert_not @user.reload.two_factor_enabled?
  end

  test "setup is refused while two-factor sign-in is on, so the secret can't be swapped" do
    log_in_as(@user)
    enable_two_factor
    secret = @user.reload.otp_secret

    post "/api/v1/users/current/two_factor/setup", as: :json

    assert_response :unprocessable_entity
    assert_equal secret, @user.reload.otp_secret
  end

  test "turning it off needs a current code" do
    log_in_as(@user)
    enable_two_factor

    delete "/api/v1/users/current/two_factor", params: { otp_code: "000000" }, as: :json
    assert_response :unprocessable_entity
    assert @user.reload.two_factor_enabled?

    delete "/api/v1/users/current/two_factor", params: { otp_code: next_code }, as: :json
    assert_response :success
    assert_not @user.reload.two_factor_enabled?
    assert_nil @user.otp_secret

    # Password alone signs in again
    reset_auth_state!
    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    assert cookies[:session_id].present?
  end

  test "wrong codes when turning it off are rate-limited" do
    log_in_as(@user)
    enable_two_factor

    with_rate_limit_store(Api::V1::TwoFactorController) do
      10.times do
        delete "/api/v1/users/current/two_factor", params: { otp_code: "000000" }, as: :json
        assert_response :unprocessable_entity
      end
      delete "/api/v1/users/current/two_factor", params: { otp_code: next_code }, as: :json
      assert_response :too_many_requests
    end
    assert @user.reload.two_factor_enabled?
  end

  # --- Signing in ------------------------------------------------------------------

  test "without two-factor sign-in the password still signs in directly" do
    sign_in_with_password
    assert_response :success
    assert_equal true, response.parsed_body["success"]
    assert_nil response.parsed_body["two_factor_required"]
    assert cookies[:session_id].present?
  end

  test "with it on, the password alone doesn't create a session; the code does" do
    enable_two_factor

    sign_in_with_password
    assert_response :success
    assert_equal true, response.parsed_body["two_factor_required"]
    assert_equal new_two_factor_session_path, response.parsed_body["redirect_url"]
    assert cookies[:session_id].blank?
    get "/api/v1/users/current", as: :json
    assert_response :unauthorized

    get new_two_factor_session_path
    assert_response :success

    assert_no_difference -> { @user.sessions.count } do
      post two_factor_session_path, params: { otp_code: "000000" }, headers: json_headers
    end
    assert_response :unauthorized

    assert_difference -> { @user.sessions.count }, 1 do
      post two_factor_session_path, params: { otp_code: next_code }, headers: json_headers
    end
    assert_response :success
    assert cookies[:session_id].present?
    get "/api/v1/users/current", as: :json
    assert_response :success
  end

  test "a wrong password never reaches the code step" do
    enable_two_factor

    sign_in_with_password(password: "wrong")
    assert_response :unauthorized

    get new_two_factor_session_path
    assert_redirected_to new_session_path
  end

  test "the code step without a password step first is refused" do
    enable_two_factor

    post two_factor_session_path, params: { otp_code: next_code }, headers: json_headers

    assert_response :unauthorized
    assert cookies[:session_id].blank?
  end

  test "the same code can't be used twice" do
    enable_two_factor
    code = next_code

    sign_in_with_password
    post two_factor_session_path, params: { otp_code: code }, headers: json_headers
    assert_response :success

    reset_auth_state!
    sign_in_with_password
    post two_factor_session_path, params: { otp_code: code }, headers: json_headers
    assert_response :unauthorized
    assert cookies[:session_id].blank?
  end

  test "a recovery code signs in once" do
    codes = enable_two_factor

    sign_in_with_password
    post two_factor_session_path, params: { otp_code: codes.first.upcase }, headers: json_headers
    assert_response :success
    assert_equal 9, @user.reload.recovery_codes_remaining

    reset_auth_state!
    sign_in_with_password
    post two_factor_session_path, params: { otp_code: codes.first }, headers: json_headers
    assert_response :unauthorized
    assert cookies[:session_id].blank?
  end

  test "the code step expires" do
    enable_two_factor

    sign_in_with_password
    travel 11.minutes
    post two_factor_session_path, params: { otp_code: totp.now }, headers: json_headers

    assert_response :unauthorized
    assert_equal [ "Sign in again." ], response.parsed_body["errors"]
    assert cookies[:session_id].blank?
  end

  test "wrong codes at sign-in are rate-limited" do
    enable_two_factor

    sign_in_with_password
    with_rate_limit_store(TwoFactorSessionsController) do
      10.times do
        post two_factor_session_path, params: { otp_code: "000000" }, headers: json_headers
        assert_response :unauthorized
      end
      post two_factor_session_path, params: { otp_code: next_code }, headers: json_headers
      assert_response :too_many_requests
    end
    assert cookies[:session_id].blank?
  end

  test "deleting the account clears two-factor sign-in" do
    user = User.create!(name: "Leaving", email: "two-factor-leaving@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    enable_two_factor(user)

    user.anonymize!

    assert_not user.reload.two_factor_enabled?
    assert_nil user.otp_secret
    assert_empty user.otp_recovery_code_digests
  end
end
