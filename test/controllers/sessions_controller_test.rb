require "test_helper"
require "minitest/mock"

class SessionsControllerTest < ActionDispatch::IntegrationTest
  setup { @user = User.take }

  test "new" do
    get new_session_path
    assert_response :success
  end

  # PCORE-279: the web app lands a device signed out elsewhere here
  test "new with signed_out shows the notice once" do
    get login_path(signed_out: 1)

    assert_redirected_to login_path
    assert_equal "You were signed out of this device.", flash[:notice]
    follow_redirect!
    assert_response :success
    assert_includes response.body, 'data-toast-notice-value="You were signed out of this device."'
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
end
