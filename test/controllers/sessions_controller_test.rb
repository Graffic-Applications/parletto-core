require "test_helper"
require "minitest/mock"

class SessionsControllerTest < ActionDispatch::IntegrationTest
  setup { @user = User.take }

  test "new" do
    get new_session_path
    assert_response :success
  end

  # The web app lands a device signed out elsewhere here
  test "new with signed_out shows the notice once" do
    get login_path(signed_out: 1)

    assert_redirected_to login_path
    assert_equal "You were signed out of this device.", flash[:notice]
    follow_redirect!
    assert_response :success
    assert_includes response.body, 'data-toast-notice-value="You were signed out of this device."'
  end

  # The web app sends a tab whose session expired to the same place;
  # its 401 left the reason in the Rails session
  test "new with signed_out after an expired session says why" do
    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
    @user.sessions.update_all(last_seen_at: 31.days.ago)
    get "/api/v1/users/current", as: :json
    assert_response :unauthorized

    get login_path(signed_out: 1)

    assert_redirected_to login_path
    assert_equal "You were signed out after 30 days without using Parletto. Log in again.", flash[:notice]

    # Once only
    get login_path(signed_out: 1)
    assert_equal "You were signed out of this device.", flash[:notice]
  end

  test "new sends a fresh instance with no users to sign-up" do
    User.stub(:none?, true) do
      get new_session_path
    end

    assert_redirected_to signup_path
  end

  test "create with valid credentials" do
    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }

    assert_redirected_to root_path
    assert cookies[:session_id]
  end

  test "create with invalid credentials" do
    post session_path, params: { session: { email: @user.email, password: "wrong" } }

    assert_redirected_to new_session_path
    assert_nil cookies[:session_id]
  end

  test "destroy" do
    sign_in_as(User.take)

    delete session_path

    assert_redirected_to new_session_path
    assert_empty cookies[:session_id]
  end

  # --- Per-account rate limit ----------------------------------------

  test "the 11th attempt at one account from a new IP is refused" do
    with_rate_limit_store do
      ten_wrong_passwords_for @user.email

      post session_path, params: { session: { email: @user.email, password: "wrong" } }, env: { "REMOTE_ADDR" => "198.51.100.1" }
      assert_redirected_to new_session_path
      assert_equal "Try again later.", flash[:alert]
    end
  end

  test "the 11th attempt (json) gets 429 with the error the login form shows" do
    with_rate_limit_store do
      ten_wrong_passwords_for @user.email

      post session_path, params: { session: { email: @user.email, password: "wrong" } }, as: :json, env: { "REMOTE_ADDR" => "198.51.100.1" }
      assert_response :too_many_requests
      assert_equal({ "success" => false, "errors" => [ "Try again later." ] }, response.parsed_body)
    end
  end

  test "a correct password on the 11th attempt is refused too, whatever the email's case" do
    with_rate_limit_store do
      ten_wrong_passwords_for @user.email

      post session_path, params: { session: { email: " #{@user.email.upcase} ", password: "parletto-demo-42" } }, env: { "REMOTE_ADDR" => "198.51.100.1" }
      assert_redirected_to new_session_path
      assert_equal "Try again later.", flash[:alert]
      assert_nil cookies[:session_id]
    end
  end

  test "an unknown address is throttled the same way, so the answer does not reveal accounts" do
    with_rate_limit_store do
      ten_wrong_passwords_for "missing-user@example.com"

      post session_path, params: { session: { email: "missing-user@example.com", password: "wrong" } }, as: :json, env: { "REMOTE_ADDR" => "198.51.100.1" }
      assert_response :too_many_requests
      assert_equal({ "success" => false, "errors" => [ "Try again later." ] }, response.parsed_body)
    end
  end

  test "ten attempts at one account do not block another account from a new IP" do
    with_rate_limit_store do
      ten_wrong_passwords_for "missing-user@example.com"

      post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }, env: { "REMOTE_ADDR" => "198.51.100.1" }
      assert_redirected_to root_path
      assert cookies[:session_id]
    end
  end

  private
    # The test environment uses :null_store, which never counts, so back the
    # rate limiter with a fresh in-memory store for each test.
    def with_rate_limit_store(&block)
      memory_store = ActiveSupport::Cache::MemoryStore.new
      SessionsController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
    end

    # Each from its own IP, so only the per-account rule can count them all
    def ten_wrong_passwords_for(email)
      10.times do |i|
        post session_path, params: { session: { email: email, password: "wrong" } }, env: { "REMOTE_ADDR" => "203.0.113.#{i + 1}" }
        assert_redirected_to new_session_path
        assert_equal "Try another email address or password.", flash[:alert]
      end
    end
end
