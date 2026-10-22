require "test_helper"

class RobotsTxtTest < ActionDispatch::IntegrationTest
  test "robots.txt disallows all crawling" do
    get "/robots.txt"
    assert_response :success
    assert_match(/^User-agent: \*$/, response.body)
    assert_match(/^Disallow: \/$/, response.body)
  end
end
