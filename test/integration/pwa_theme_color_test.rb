require "test_helper"

# PCORE-391: the installed app's title and bottom bars use Parletto plum
# (--color-parletto-plum, #7b235e), not the old teal.
class PwaThemeColorTest < ActionDispatch::IntegrationTest
  PLUM = "#7b235e".freeze

  test "the served web manifest has the plum theme_color" do
    get "/site.webmanifest"
    assert_response :success

    manifest = JSON.parse(response.body)
    assert_equal PLUM, manifest["theme_color"]
    assert_equal "#ffffff", manifest["background_color"]
  end

  test "the app layout has a theme-color meta matching the manifest" do
    get new_session_path
    assert_response :success

    assert_select "meta[name='theme-color'][content='#{PLUM}']", count: 1
    assert_select "meta[name='apple-mobile-web-app-status-bar-style'][content='default']", count: 1
  end
end
