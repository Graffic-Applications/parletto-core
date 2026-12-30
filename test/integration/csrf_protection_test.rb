require "test_helper"

class CsrfProtectionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("csrf-test@example.com", "Csrf User")
    log_in_as(@user)

    @original_forgery_protection = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
  end

  def teardown
    ActionController::Base.allow_forgery_protection = @original_forgery_protection
  end

  test "JSON request without a CSRF token gets 422 with the standard error shape" do
    delete session_path, as: :json

    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Your session expired. Please try again." ], "code" => "invalid_csrf_token" }, response.parsed_body)
  end

  test "HTML request without a CSRF token redirects to login with a message" do
    delete session_path

    assert_redirected_to login_path
    assert_equal "Your session expired. Please try again.", flash[:danger]
  end

  test "rejected request does not run the action" do
    assert_no_difference -> { Session.count } do
      delete session_path, as: :json
    end
  end
end
