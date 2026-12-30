require "test_helper"

class ContentSecurityPolicyTest < ActionDispatch::IntegrationTest
  def script_src_nonce
    header = response.headers["Content-Security-Policy"]
    assert header.present?, "expected a Content-Security-Policy header"
    script_src = header.split(";").map(&:strip).find { |directive| directive.start_with?("script-src") }
    assert script_src, "expected a script-src directive in #{header.inspect}"
    script_src[/'nonce-([^']*)'/, 1]
  end

  test "fresh visitor to /signup gets a non-empty nonce that is applied to the inline script" do
    get signup_path
    assert_response :success

    nonce = script_src_nonce
    assert nonce.present?, "expected a non-empty nonce in script-src"
    assert_select "meta[name=csp-nonce][content=?]", nonce
    assert_select "script[nonce=?]", nonce, text: /user_timezone/
  end

  test "nonce differs between requests" do
    get signup_path
    first_nonce = script_src_nonce

    get signup_path
    second_nonce = script_src_nonce

    assert first_nonce.present?
    assert second_nonce.present?
    assert_not_equal first_nonce, second_nonce
  end

  test "frames are only this app and the YouTube and Vimeo players; nothing else opens them up" do
    get signup_path
    directives = response.headers["Content-Security-Policy"].split(";").map(&:strip)
      .to_h { |directive| directive.split(/\s+/, 2) }

    assert_equal "'self' https://www.youtube-nocookie.com https://player.vimeo.com", directives["frame-src"]
    # frame-src falls back to child-src, then default-src: neither allows more
    assert_not directives.key?("child-src")
    assert_equal "'self'", directives["default-src"]
    assert_equal "'none'", directives["frame-ancestors"]
  end
end
