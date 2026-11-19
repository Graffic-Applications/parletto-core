require "test_helper"

# A session idle for longer than Session::SESSION_EXPIRY_DURATION is
# destroyed on the next request, and the sign-in page says why.
class ExpiredSessionTest < ActionDispatch::IntegrationTest
  EXPIRED_NOTICE = "You were signed out after 30 days without using Parletto. Log in again.".freeze

  setup do
    @created_objects = []
    @user = create_user("expired-#{SecureRandom.hex(4)}@example.com", "Ben Idle")
    @organization = create_organization("Idle Co")
    @channel = create_channel("plans")
  end

  test "a deep link with an expired session lands on the sign-in page with the notice, then back on the link" do
    log_in_as(@user)
    @user.sessions.update_all(last_seen_at: 31.days.ago)
    channel_path = organization_organization_channel_path(@organization, @channel)

    get channel_path

    assert_redirected_to new_session_path
    assert_equal EXPIRED_NOTICE, flash[:notice]
    assert_empty @user.sessions.reload
    follow_redirect!
    assert_response :success
    assert_includes response.body, %(data-toast-notice-value="#{EXPIRED_NOTICE}")

    # Shown once: a reload of the sign-in page is quiet
    get new_session_path
    assert_not_includes response.body, EXPIRED_NOTICE

    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    assert_redirected_to "http://www.example.com#{channel_path}"
  end

  test "a signed-out visitor without a cookie gets no notice" do
    get organization_organization_channel_path(@organization, @channel)

    assert_redirected_to new_session_path
    assert_nil flash[:notice]
  end

  test "a session that is still active is not signed out" do
    log_in_as(@user)
    @user.sessions.update_all(last_seen_at: 29.days.ago)

    get organization_organization_channel_path(@organization, @channel)

    assert_response :success
    assert_equal 1, @user.sessions.count
  end

  test "signing in again clears a notice the browser never showed" do
    log_in_as(@user)
    @user.sessions.update_all(last_seen_at: 31.days.ago)
    get "/api/v1/users/current", as: :json
    assert_response :unauthorized

    log_in_as(@user)
    delete session_path
    get new_session_path(signed_out: 1)

    assert_equal "You were signed out of this device.", flash[:notice]
  end
end
