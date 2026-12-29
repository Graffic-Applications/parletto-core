require "test_helper"

# Comment anchors in a channel document: offsets into its displayed text,
# a mark around the quote in the stored HTML, found again after edits.
class DocumentCommentThreadTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("comment-model-me@example.com", "Comment Model Me")
    @organization = create_organization("Comment Model Org")
    @channel = create_channel("comment-model-room")
    @document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Plan",
      body: "<div>Ship the beta in May. Then ship the beta to everyone.</div>")
  end

  def comment_on(quote, near:)
    thread = @document.comment_threads.create!(author: @user, quoted_text: quote, start_offset: near,
      end_offset: near + quote.length)
    thread.comments.create!(author: @user, body: "Why?")
    @document.wrap_comment_marks!([ [ thread.id, quote, near ] ])
    thread
  end

  # Where the +nth+ +quote+ starts in the displayed text, which also has
  # the rendered layout's whitespace
  def at(quote, nth = 0)
    text = @document.document_text.text
    index = -1
    (nth + 1).times { index = text.index(quote, index + 1) }
    DocumentText.utf16_length(text[0...index])
  end

  def stored_html
    @document.stored_body_html
  end

  test "the quote is marked in the stored HTML without a new version, and nobody else sees the mark" do
    start = at("the beta", 1)
    text = @document.document_text.text
    thread = comment_on("the beta", near: start)

    assert_equal text, @document.document_text.text, "the mark leaves the text as it was"

    assert_includes stored_html, %(Then ship <mark data-comment-id="#{thread.id}">the beta</mark> to everyone)
    assert_equal 1, @document.reload.lock_version
    assert_equal [ start, start + 8 ], thread.locate(@document.document_text)
    html = ChannelDocument.render_html(@document.reload.body, @organization)
    assert_not_includes html, "<mark"
    assert_includes html, "Then ship the beta to everyone"
  end

  test "a mark at the start of a paragraph changes neither the rendered body nor its text" do
    before = ChannelDocument.render_html(@document.body, @organization)
    text = @document.document_text.text
    start = at("Ship the beta")
    thread = comment_on("Ship the beta", near: start)

    assert_includes stored_html, %(<div><mark data-comment-id="#{thread.id}">Ship the beta</mark>)
    assert_equal before, ChannelDocument.render_html(@document.reload.body, @organization)
    assert_equal text, @document.document_text.text
    assert_equal [ start, start + 13 ], thread.locate(@document.document_text)
  end

  test "after an edit the anchor follows the quote nearest where it was, and is marked again" do
    thread = comment_on("the beta", near: at("the beta", 1))

    @document.save_edit!(user: @user, base_version: 1,
      body: "<div>Plan: ship the beta in May. Then ship the beta to everyone, then party.</div>")

    thread.reload
    start = at("the beta", 1)
    assert_equal [ start, start + 8 ], [ thread.start_offset, thread.end_offset ]
    assert_includes stored_html, %(Then ship <mark data-comment-id="#{thread.id}">the beta</mark> to everyone)
  end

  test "a mark kept through an edit anchors even when the text inside it changed" do
    thread = comment_on("the beta", near: at("the beta", 1))

    @document.save_edit!(user: @user, base_version: 1,
      body: %(<div>Then ship <mark data-comment-id="#{thread.id}">the release</mark> to everyone.</div>))

    start = at("the release")
    assert_equal [ start, start + 11 ], thread.reload.locate(@document.document_text)
  end

  test "a quote that was deleted leaves the thread unanchored with its quote" do
    start = at("to everyone")
    thread = comment_on("to everyone", near: start)

    @document.save_edit!(user: @user, base_version: 1, body: "<div>Ship it in May.</div>")

    assert_nil thread.reload.locate(@document.document_text)
    assert_equal "to everyone", thread.quoted_text
    assert_equal [ start, start + 11 ], [ thread.start_offset, thread.end_offset ]
  end

  test "offsets count UTF-16 code units, as the browser does" do
    @document.save_edit!(user: @user, base_version: 1, body: "<div>🚀 Launch <strong>now</strong>, launch later</div>")
    text = @document.document_text
    rocket = text.text.index("🚀")

    # The rocket is one character in Ruby, two in the browser
    assert_equal [ rocket + 3, rocket + 9 ], text.locate(thread_id: 0, quoted_text: "Launch", near_offset: 0)
    assert_equal [ rocket + 15, rocket + 21 ], text.locate(thread_id: 0, quoted_text: "launch", near_offset: 0)
  end

  test "a quote across formatting gets no mark but is still found by its text" do
    @document.save_edit!(user: @user, base_version: 1, body: "<div>Ship <strong>the</strong> beta</div>")
    start = at("Ship the beta")
    thread = comment_on("Ship the beta", near: start)

    assert_not_includes stored_html, "<mark"
    assert_equal [ start, start + 13 ], thread.locate(@document.document_text)
  end
end
