require "test_helper"

# /.well-known/assetlinks.json and /.well-known/apple-app-site-association
# (PCORE-598): built from ENV, signed out, 404 until configured
class AppLinksControllerTest < ActionDispatch::IntegrationTest
  VARS = %w[APP_LINKS_ANDROID_PACKAGE APP_LINKS_ANDROID_CERT_SHA256 APP_LINKS_IOS_APP_IDS].freeze

  setup do
    @previous = VARS.index_with { |name| ENV[name] }
    VARS.each { |name| ENV.delete(name) }
  end

  teardown do
    @previous.each { |name, value| ENV[name] = value }
  end

  test "both are 404s until configured" do
    get "/.well-known/assetlinks.json"
    assert_response :not_found

    get "/.well-known/apple-app-site-association"
    assert_response :not_found
  end

  test "assetlinks.json needs both the package and a fingerprint" do
    ENV["APP_LINKS_ANDROID_PACKAGE"] = "com.parletto.app"
    get "/.well-known/assetlinks.json"
    assert_response :not_found

    ENV["APP_LINKS_ANDROID_PACKAGE"] = nil
    ENV["APP_LINKS_ANDROID_CERT_SHA256"] = "AA:BB"
    get "/.well-known/assetlinks.json"
    assert_response :not_found
  end

  test "assetlinks.json lets the Android app handle the server's links" do
    ENV["APP_LINKS_ANDROID_PACKAGE"] = " com.parletto.app "
    ENV["APP_LINKS_ANDROID_CERT_SHA256"] = "a5:f9:00:01, ,0A:0B:0C:0D,"

    get "/.well-known/assetlinks.json"

    assert_response :success
    assert_equal "application/json", response.media_type
    assert_equal [ {
      "relation" => [ "delegate_permission/common.handle_all_urls" ],
      "target" => {
        "namespace" => "android_app",
        "package_name" => "com.parletto.app",
        "sha256_cert_fingerprints" => [ "A5:F9:00:01", "0A:0B:0C:0D" ]
      }
    } ], response.parsed_body
  end

  test "apple-app-site-association lists the invite paths for the iOS app" do
    ENV["APP_LINKS_IOS_APP_IDS"] = "ABCDE12345.com.parletto.app, ABCDE12345.org.example.chat"

    get "/.well-known/apple-app-site-association"

    assert_response :success
    # iOS needs JSON, served without a redirect from the exact path
    assert_equal "application/json", response.media_type
    assert_equal({
      "applinks" => {
        "details" => [ {
          "appIDs" => [ "ABCDE12345.com.parletto.app", "ABCDE12345.org.example.chat" ],
          "components" => [ { "/" => "/invitations/*" }, { "/" => "/login" }, { "/" => "/signup" }, { "/" => "/join/*" } ]
        } ]
      }
    }, JSON.parse(response.body))
  end

  test "the Android intent filter takes the same paths" do
    manifest = Rails.root.join("mobile/android/app/src/main/AndroidManifest.xml")
    skip "no mobile/ in this checkout" unless manifest.exist?

    filter = manifest.read[%r{<activity-alias\s+android:name="\.AppLinks".*?</activity-alias>}m]
    android = filter.scan(/android:(path|pathPrefix)="([^"]+)"/).map { |kind, path| kind == "pathPrefix" ? "#{path}*" : path }

    assert_equal AppLinksController::PATHS.sort, android.sort
  end

  test "the invitation email links to paths the apps open" do
    paths = AppLinksController::PATHS.map { |path| path.delete_suffix("*") }

    assert invitation_path("token").start_with?("/invitations/")
    assert_includes paths, "/invitations/"
    assert_includes paths, login_path
    assert_includes paths, signup_path
    assert join_link_path("token").start_with?("/join/")
  end
end
