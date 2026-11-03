require "test_helper"

class PublicFileCacheControlTest < ActionDispatch::IntegrationTest
  ONE_YEAR = "public, max-age=#{1.year.to_i}, immutable".freeze
  SHORT = "public, max-age=300".freeze

  setup do
    @vite_asset_dir = Rails.public_path.join(ViteRuby.config.public_output_dir, "assets")
    FileUtils.mkdir_p(@vite_asset_dir)
    @vite_asset = @vite_asset_dir.join("cache-control-test-#{SecureRandom.hex(4)}.js")
    File.write(@vite_asset, "// fingerprinted\n")
  end

  teardown do
    FileUtils.rm_f(@vite_asset)
  end

  test "test env uses the production public file server header" do
    assert_equal ONE_YEAR, Rails.application.config.public_file_server.headers["cache-control"]
  end

  test "robots.txt gets a short cache-control" do
    get "/robots.txt"
    assert_response :success
    assert_equal SHORT, response.headers["cache-control"]
  end

  test "other non-fingerprinted public files get a short cache-control" do
    %w[/icon.png /site.webmanifest /404.html /500.html].each do |path|
      get path
      assert_response :success, path
      assert_equal SHORT, response.headers["cache-control"], path
    end
  end

  test "the service worker gets no-cache (PCORE-285)" do
    get "/service-worker.js"
    assert_response :success
    assert_equal "no-cache", response.headers["cache-control"]
    assert_equal "text/javascript", response.media_type
  end

  test "fingerprinted vite assets keep the one-year cache-control" do
    get "/#{ViteRuby.config.public_output_dir}/assets/#{@vite_asset.basename}"
    assert_response :success
    assert_equal ONE_YEAR, response.headers["cache-control"]
  end

  test "app responses are left alone" do
    get "/up"
    assert_response :success
    assert_not_equal SHORT, response.headers["cache-control"]
  end
end
