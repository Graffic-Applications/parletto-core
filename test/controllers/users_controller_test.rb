require "test_helper"

class UsersControllerTest < ActionDispatch::IntegrationTest
  test "should get new" do
    get new_user_url
    if response.status == 302
      puts "\n[DEBUG] UsersControllerTest#test_should_get_new"
      puts "[DEBUG] Response status: #{response.status}"
      puts "[DEBUG] Redirect location: #{response.location}"
      puts "[DEBUG] Request URL: #{new_user_url}"
      puts "[DEBUG] Request path: #{request.path}"
      puts "[DEBUG] Request host: #{request.host}"
      puts "[DEBUG] Cookies before: #{cookies.to_hash.inspect}"
    end
    assert_response :success
  end

  test "should create user" do
    assert_difference("User.count") do
      post users_url, params: { user: { name: "Test User", email: "test@example.com", password: "password123", password_confirmation: "password123" } }
    end
    assert_redirected_to onboarding_organizations_path
  end

  test "should not reveal if email is already taken" do
    existing_email = users(:one).email

    assert_no_difference("User.count") do
      post users_url,
        params: {
          user: {
            name: "Another User",
            email: existing_email,
            password: "password123",
            password_confirmation: "password123"
          }
        },
        as: :json
    end

    assert_response :unprocessable_entity

    body = JSON.parse(@response.body)
    assert_equal false, body["success"]
    assert_includes body["errors"], "email/password combination is unavailable"
    refute_includes body["errors"].join(" "), "already been taken"
    refute_includes body["errors"].join(" "), "already in use"
  end
end
