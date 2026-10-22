require "test_helper"

class BrowserSupportTest < ActionDispatch::IntegrationTest
  SUPPORTED = {
    "iOS 16.7 Safari" => "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.7.10 Mobile/15E148 Safari/604.1",
    "iOS 17.1 Safari" => "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1.2 Mobile/15E148 Safari/604.1",
    "Android Chrome 119" => "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36"
  }.freeze

  UNSUPPORTED = {
    "iOS 16.3 Safari" => "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
    "Chrome 110" => "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
  }.freeze

  SUPPORTED.each do |name, user_agent|
    test "#{name} can open the login page" do
      get login_path, headers: { "User-Agent" => user_agent }
      assert_response :success
    end
  end

  UNSUPPORTED.each do |name, user_agent|
    test "#{name} gets the unsupported browser page" do
      get login_path, headers: { "User-Agent" => user_agent }
      assert_response :not_acceptable
    end
  end
end
