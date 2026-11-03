require "test_helper"
require "minitest/mock"

class SignUpRateLimitTest < ActionDispatch::IntegrationTest
  # The test environment uses :null_store, which never counts, so back the
  # rate limiter with a real in-memory store for these tests.
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    UsersController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  def sign_up_params(index)
    {
      user: {
        name: "Rate Limit #{index}",
        email: "rate-limit-#{index}@example.com",
        password: "parletto-demo-42",
        password_confirmation: "parletto-demo-42"
      }
    }
  end

  test "sixth HTML sign-up from one IP within ten minutes is redirected and creates no user" do
    with_rate_limit_store do
      assert_difference "User.count", 5 do
        5.times do |i|
          post users_path, params: sign_up_params(i), env: { "REMOTE_ADDR" => "203.0.113.7" }
          assert_redirected_to onboarding_organizations_path
          delete session_path
        end
      end

      assert_no_difference "User.count" do
        post users_path, params: sign_up_params(5), env: { "REMOTE_ADDR" => "203.0.113.7" }
      end
      assert_redirected_to signup_path
      assert_equal "Try again later.", flash[:alert]
    end
  end

  test "sixth JSON sign-up from one IP within ten minutes gets 429 and creates no user" do
    with_rate_limit_store do
      assert_difference "User.count", 5 do
        5.times do |i|
          post users_path, params: sign_up_params(i), as: :json, env: { "REMOTE_ADDR" => "203.0.113.8" }
          assert_response :success
          delete session_path
        end
      end

      assert_no_difference "User.count" do
        post users_path, params: sign_up_params(5), as: :json, env: { "REMOTE_ADDR" => "203.0.113.8" }
      end
      assert_response :too_many_requests
      assert_equal({ "success" => false, "errors" => [ "Try again later." ] }, response.parsed_body)
    end
  end

  test "sign-ups from a different IP are not affected" do
    with_rate_limit_store do
      5.times do |i|
        post users_path, params: sign_up_params(i), env: { "REMOTE_ADDR" => "203.0.113.9" }
        delete session_path
      end

      assert_difference "User.count", 1 do
        post users_path, params: sign_up_params(5), env: { "REMOTE_ADDR" => "198.51.100.1" }
      end
      assert_redirected_to onboarding_organizations_path
    end
  end
end
