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

  test "as_client_json has the same-origin thumbnail URL, or nil without one" do
    @created_objects = []
    @user = create_user("link-preview-json@example.com", "Json")
    @organization = create_organization("Link Preview Json Org")
    channel = create_channel("json")
    message = Message.create!(user: @user, channel: channel, content: "<div>https://example.com/</div>")
    preview = message.create_link_preview!(url: "https://example.com/", title: "Example",
      image_url: "https://cdn.example.com/cover.png", fetched_at: Time.current)

    assert_nil preview.as_client_json[:thumbnail_url]

    preview.thumbnail.attach(io: StringIO.new(+"webp"), filename: "thumbnail.webp", content_type: "image/webp",
      key: "organizations/#{channel.organization_id}/icons/link-preview-abc")

    assert_equal "/uploads/organizations/#{channel.organization_id}/icons/link-preview-abc",
      preview.as_client_json[:thumbnail_url]
  end

  test "message_link? is a channel or thread path with ?message=, on any host" do
    assert LinkPreview.message_link?("https://app.parletto.com/organizations/1/channels/2?message=3")
    assert LinkPreview.message_link?("http://localhost:3000/organizations/1/channels/2/threads/9?message=3")
    assert LinkPreview.message_link?("https://chat.example.org/organizations/1/channels/2?x=1&message=3")
    assert_not LinkPreview.message_link?("https://app.parletto.com/organizations/1/channels/2")
    assert_not LinkPreview.message_link?("https://app.parletto.com/organizations/1/channels/2?message=abc")
    assert_not LinkPreview.message_link?("https://example.com/blog?message=3")
    assert_not LinkPreview.message_link?("not a url ::")
  end

  test "first_url_in returns nil for blank content" do
    assert_nil LinkPreview.first_url_in("")
    assert_nil LinkPreview.first_url_in("<div>no links</div>")
  end
end
