require "test_helper"

class LinkPreviewFetcherTest < ActionDispatch::IntegrationTest
  # Stands in for SafeHttpFetcher: serves one canned page or raises.
  class StubHttp
    def initialize(body: nil, url: "https://example.com/post", error: nil)
      @body = body
      @url = url
      @error = error
    end

    def get(_url)
      raise @error if @error

      SafeHttpFetcher::Response.new(url: @url, status: 200, content_type: "text/html", body: @body)
    end
  end

  def fetch(body, url: "https://example.com/post", final_url: url)
    LinkPreviewFetcher.fetch(url, http: StubHttp.new(body: body, url: final_url))
  end

  test "reads OpenGraph tags" do
    preview = fetch(<<~HTML)
      <html><head>
        <title>Fallback title</title>
        <meta property="og:title" content="  The   Title ">
        <meta property="og:description" content="A short description.">
        <meta property="og:image" content="https://cdn.example.com/cover.png">
        <meta property="og:site_name" content="Example Blog">
      </head></html>
    HTML

    assert_equal({
      url: "https://example.com/post",
      title: "The Title",
      description: "A short description.",
      image_url: "https://cdn.example.com/cover.png",
      site_name: "Example Blog"
    }, preview)
  end

  test "falls back to the title tag, meta description and host name" do
    preview = fetch(<<~HTML, url: "https://www.example.org/a", final_url: "https://www.example.org/a")
      <html><head><title>Plain page</title><meta name="description" content="Plain description"></head></html>
    HTML

    assert_equal "Plain page", preview[:title]
    assert_equal "Plain description", preview[:description]
    assert_equal "example.org", preview[:site_name]
    assert_nil preview[:image_url]
  end

  test "makes a relative image URL absolute against the final URL" do
    preview = fetch(<<~HTML, final_url: "https://example.com/blog/post")
      <head><meta property="og:title" content="T"><meta property="og:image" content="/img/cover.jpg"></head>
    HTML

    assert_equal "https://example.com/img/cover.jpg", preview[:image_url]
  end

  test "drops image URLs that are not http(s)" do
    preview = fetch(<<~HTML)
      <head><meta property="og:title" content="T"><meta property="og:image" content="javascript:alert(1)"></head>
    HTML

    assert_nil preview[:image_url]
  end

  test "truncates long values" do
    preview = fetch(%(<head><meta property="og:title" content="#{'t' * 500}"><meta property="og:description" content="#{'d' * 900}"></head>))

    assert_equal LinkPreviewFetcher::MAX_TITLE_LENGTH, preview[:title].length
    assert_equal LinkPreviewFetcher::MAX_DESCRIPTION_LENGTH, preview[:description].length
  end

  test "returns nil for a page with no title or description" do
    assert_nil fetch("<html><body><p>Nothing here</p></body></html>")
  end

  test "returns nil when the fetch is refused" do
    http = StubHttp.new(error: SafeHttpFetcher::BlockedAddress.new("private"))

    assert_nil LinkPreviewFetcher.fetch("http://internal.example/", http: http)
  end
end
