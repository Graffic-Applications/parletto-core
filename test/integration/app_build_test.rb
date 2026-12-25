require "test_helper"

# PCORE-714: a page tells it was redeployed under by comparing the build its
# layout stamped with the X-Parletto-Build header of any API response, or
# with GET /api/v1/version when the app comes back to the foreground.
class AppBuildTest < ActionDispatch::IntegrationTest
  BUILD = "0.1.20 (abc1234)".freeze

  test "the React layout stamps the build in a meta tag" do
    Parletto.stub(:build_id, BUILD) { get login_path }

    assert_response :success
    assert_select "meta[name=parletto-build][content=?]", BUILD
  end

  test "the version endpoint answers without a session" do
    Parletto.stub(:build_id, BUILD) { get "/api/v1/version", as: :json }

    assert_response :success
    assert_equal({ "build" => BUILD }, response.parsed_body)
    assert_equal BUILD, response.headers["X-Parletto-Build"]
  end

  test "every API response carries the build" do
    log_in_as(users(:one))

    Parletto.stub(:build_id, BUILD) { get "/api/v1/users/current", as: :json }
    assert_response :success
    assert_equal BUILD, response.headers["X-Parletto-Build"]
  end

  test "a refused API request carries it too, so a signed-out page still learns of a deploy" do
    Parletto.stub(:build_id, BUILD) { get "/api/v1/users/current", as: :json }
    assert_response :unauthorized
    assert_equal BUILD, response.headers["X-Parletto-Build"]
  end

  test "an unmatched API path carries it too" do
    Parletto.stub(:build_id, BUILD) { get "/api/v1/no-such-thing", as: :json }

    assert_response :not_found
    assert_equal BUILD, response.headers["X-Parletto-Build"]
  end
end
