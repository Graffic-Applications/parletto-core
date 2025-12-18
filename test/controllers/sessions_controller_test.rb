require "test_helper"

class SessionsControllerTest < ActionDispatch::IntegrationTest
  setup { @user = User.take }

  test "new" do
    get new_session_path
    if response.status == 302
      puts "\n[DEBUG] SessionsControllerTest#test_new"
      puts "[DEBUG] Response status: #{response.status}"
      puts "[DEBUG] Redirect location: #{response.location}"
      puts "[DEBUG] Request path: #{request.path}"
      puts "[DEBUG] Request host: #{request.host}"
      puts "[DEBUG] Cookies before: #{cookies.to_hash.inspect}"
      puts "[DEBUG] Session: #{session.to_hash.inspect}"
    end
    assert_response :success
  end

  test "create with valid credentials" do
    post session_path, params: { session: { email: @user.email, password: "password123" } }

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
