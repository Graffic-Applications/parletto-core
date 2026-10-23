require "test_helper"

class LinkPreviewTest < ActiveSupport::TestCase
  test "first_url_in finds a link's href" do
    html = %(<div>See <a href="https://example.com/docs">the docs</a> and https://other.example</div>)

    assert_equal "https://example.com/docs", LinkPreview.first_url_in(html)
  end

  test "first_url_in finds a URL typed as plain text and trims trailing punctuation" do
    assert_equal "https://example.com/a?b=1", LinkPreview.first_url_in("<div>Look (https://example.com/a?b=1).</div>")
  end

  test "first_url_in takes whichever URL comes first" do
    html = %(<div>http://first.example then <a href="https://second.example">x</a></div>)

    assert_equal "http://first.example", LinkPreview.first_url_in(html)
  end

  test "first_url_in ignores non-http links and attachments" do
    html = <<~HTML
      <div><a href="mailto:a@example.com">mail</a> <a href="javascript:alert(1)">x</a></div>
      <action-text-attachment url="https://cdn.example.com/cat.png"></action-text-attachment>
      <figure data-trix-attachment="{}"><img src="https://cdn.example.com/dog.png"></figure>
    HTML

    assert_nil LinkPreview.first_url_in(html)
  end

  test "first_url_in returns nil for blank content" do
    assert_nil LinkPreview.first_url_in("")
    assert_nil LinkPreview.first_url_in("<div>no links</div>")
  end
end
