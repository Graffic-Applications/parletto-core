require "test_helper"

# The installed app's title and bottom bars use Parletto plum
# (--color-parletto-plum, #7b235e), not the old teal. Its launch screen and
# first paint use the app's background for the user's theme, not white.
class PwaThemeColorTest < ActionDispatch::IntegrationTest
  PLUM = "#7b235e".freeze
  DARK = StartupImagesHelper::BACKGROUNDS.fetch("dark")

  test "the served web manifest has the plum theme_color" do
    get "/site.webmanifest"
    assert_response :success

    manifest = JSON.parse(response.body)
    assert_equal PLUM, manifest["theme_color"]
    # Android's splash and iOS's fallback one; there is no dark variant
    assert_equal "#ffffff", manifest["background_color"]
  end

  test "the app layout has a theme-color meta matching the manifest" do
    get new_session_path
    assert_response :success

    assert_select "meta[name='theme-color'][content='#{PLUM}']", count: 1
    assert_select "meta[name='apple-mobile-web-app-status-bar-style'][content='default']", count: 1
  end

  test "signed out, the first paint follows the system scheme" do
    get new_session_path

    assert_select "html[data-theme='system']:not(.dark)"
    assert_select "meta[name='color-scheme'][content='light dark']", count: 1
    assert_select "style", text: /html\.dark \{ background-color: #{DARK}; color-scheme: dark; \}/
  end

  test "an explicit Dark is dark from the first paint" do
    users(:one).update!(theme: "dark")
    log_in_as(users(:one))
    get root_path

    assert_select "html.dark[data-theme='dark']"
    assert_select "meta[name='color-scheme'][content='dark']", count: 1
  end

  test "an explicit Light stays light on a dark device" do
    users(:one).update!(theme: "light")
    log_in_as(users(:one))
    get root_path

    assert_select "html[data-theme='light']:not(.dark)"
    assert_select "meta[name='color-scheme'][content='light']", count: 1
  end

  test "iOS gets a light and a dark launch screen for every device, and each exists" do
    get new_session_path

    links = css_select("link[rel='apple-touch-startup-image']")
    images = StartupImagesHelper.images
    assert_equal images.size, links.size
    assert_equal images.size / 2, links.count { |link| link["media"].include?("(prefers-color-scheme: dark)") }
    assert_equal images.size / 2, links.count { |link| link["media"].include?("(prefers-color-scheme: light)") }
    assert_equal links.size, links.map { |link| link["media"] }.uniq.size

    phone = links.find do |link|
      link["media"] == "screen and (device-width: 393px) and (device-height: 852px) " \
        "and (-webkit-device-pixel-ratio: 3) and (orientation: portrait) and (prefers-color-scheme: dark)"
    end
    assert phone, "no dark launch screen for a 393x852 iPhone"
    assert_match %r{/startup/dark-1179x2556-\h+\.png\z}, phone["href"]

    images.each do |image|
      path = Rails.root.join("app/assets/images", image.filename)
      assert path.exist?, "#{image.filename} is missing; run bin/generate-startup-images"
      # iOS ignores a launch screen that isn't exactly the screen's size;
      # a PNG's width and height are the first fields of its IHDR chunk
      assert_equal image.pixel_size, File.binread(path, 8, 16).unpack("NN"), image.filename
    end
  end
end
