require "test_helper"

# A bare controller that raises each exception ErrorHandler knows about
class ErrorHandlerProbeController < ActionController::Base
  include ErrorHandler

  def record_not_found = raise(ActiveRecord::RecordNotFound, "Couldn't find Channel")
  def record_invalid = raise(ActiveRecord::RecordInvalid, User.new.tap(&:valid?))
  def parameter_missing = params.require(:message)
  def invalid_token = raise(ActionController::InvalidAuthenticityToken)
  def unexpected = raise("boom")
end

# handle_standard_error re-raises when Rails.env.local?, so in test the specific
# handlers look fine even when StandardError shadows them (show_exceptions maps
# RecordNotFound to 404 anyway). Run as production so a shadowed handler shows up
# as a 500 or an "unexpected error" flash.
class ErrorHandlerProductionTest < ActionController::TestCase
  tests ErrorHandlerProbeController

  UNEXPECTED = "An unexpected error occurred. Please try again later."

  def process(...)
    with_routing do |set|
      set.draw do
        root to: "error_handler_probe#unexpected"
        get "login", to: "error_handler_probe#unexpected", as: :login
        %w[record_not_found record_invalid parameter_missing invalid_token unexpected].each do |action|
          get "probe/#{action}", to: "error_handler_probe##{action}"
          post "probe/#{action}", to: "error_handler_probe##{action}"
        end
      end

      Rails.stub(:env, ActiveSupport::EnvironmentInquirer.new("production")) { super }
    end
  end

  test "missing record gives 404 JSON" do
    get :record_not_found, format: :json

    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Record not found" ] }, response.parsed_body)
  end

  test "missing record redirects back HTML with a not found message" do
    get :record_not_found

    assert_redirected_to "/"
    assert_equal "The requested resource was not found.", flash[:danger]
  end

  test "invalid record gives 422 JSON with the validation errors" do
    get :record_invalid, format: :json

    assert_response :unprocessable_entity
    assert_not response.parsed_body["success"]
    assert_equal User.new.tap(&:valid?).errors.full_messages, response.parsed_body["errors"]
  end

  test "invalid record redirects back HTML with the validation errors" do
    get :record_invalid

    assert_redirected_to "/"
    assert_equal User.new.tap(&:valid?).errors.full_messages.join(", "), flash[:danger]
  end

  test "missing parameter gives 400 JSON naming the parameter" do
    get :parameter_missing, format: :json

    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "Missing required parameter: message" ] }, response.parsed_body)
  end

  test "missing parameter redirects back HTML with a missing information message" do
    get :parameter_missing

    assert_redirected_to "/"
    assert_equal "Missing required information.", flash[:danger]
  end

  test "invalid CSRF token still gives 422 JSON" do
    get :invalid_token, format: :json

    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Your session expired. Please try again." ], "code" => "invalid_csrf_token" }, response.parsed_body)
  end

  test "any other error gives 500 JSON" do
    get :unexpected, format: :json

    assert_response :internal_server_error
    assert_equal({ "success" => false, "errors" => [ UNEXPECTED ] }, response.parsed_body)
  end

  # Going back from a failed page load lands on a page that fails the same way:
  # on a full disk /login went to /, which went back to /login (PCORE-480)
  test "any other error on a page load renders the 500 page instead of redirecting" do
    get :unexpected

    assert_response :internal_server_error
    assert_equal File.read(Rails.public_path.join("500.html")), response.body
    assert_nil flash[:danger]
  end

  test "any other error on a form post redirects back HTML with an unexpected error message" do
    post :unexpected

    assert_redirected_to "/"
    assert_equal UNEXPECTED, flash[:danger]
  end
end
