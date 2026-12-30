require "application_system_test_case"

# PCORE-614: GIFs, stickers and Emoji Kitchen images from Gboard, and images
# pasted from its clipboard strip, go into the composer and the thread reply
# composer as uploads and send like a picked file. A browser hands them over
# as a paste with the file, or with only an <img> pointing at it; the Android
# app passes them in as a "parletto:keyboard-image" event. Text pastes stay
# text.
class ComposerKeyboardImagesTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze
  UPLOADED_FIGURE = "figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']".freeze

  def setup
    @created_objects = []
    @user = create_user("keyboard-images@example.com", "Keyboard Images")
    @organization = create_organization("Keyboard Images Org")
    @channel = create_channel("keyboard-images")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "a pasted GIF file is uploaded and sent" do
    open_channel

    # As Chrome passes on an image: the file, plus HTML with an <img> of it
    paste_file(COMPOSER, "tiny.gif", "image/gif", html: %(<img src="https://media.tenor.com/x/tenor.gif">))

    assert_sends_blob(COMPOSER, "image/gif") { @channel.messages.order(:id).last }
  end

  test "a pasted <img> URL is downloaded, uploaded and sent" do
    open_channel

    paste_html(COMPOSER, %(<img src="#{page_origin}/icon.png">))

    assert_sends_blob(COMPOSER, "image/png") { @channel.messages.order(:id).last }
  end

  test "an image from the Android app's keyboard is uploaded and sent" do
    open_channel

    gif = Base64.strict_encode64(file_fixture("tiny.gif").binread)
    page.execute_script(<<~JS)
      window.dispatchEvent(new CustomEvent("parletto:keyboard-image", {
        detail: { mimeType: "image/gif", data: "#{gif}" }
      }));
    JS

    assert_sends_blob(COMPOSER, "image/gif") { @channel.messages.order(:id).last }
  end

  test "a GIF file and an <img> URL go into a thread reply" do
    root = MessageCreationService.create(params: { content: "<div>Thread root</div>" },
      user: @user, channel: @channel, organization: @organization)
    visit organization_organization_channel_thread_path(@organization, @channel, root_id: root.id)
    assert_selector "#{REPLY_COMPOSER}:focus"

    paste_file(REPLY_COMPOSER, "tiny.gif", "image/gif")
    paste_html(REPLY_COMPOSER, %(<img src="#{page_origin}/icon.png">))
    assert_selector "#{REPLY_COMPOSER} #{UPLOADED_FIGURE}", count: 2

    find(REPLY_COMPOSER).send_keys(:enter)

    wait_until { root.replies.exists? }
    reply = root.replies.last
    assert_equal %w[image/gif image/png], reply.content.embeds.map { |embed| embed.blob.content_type }
  end

  test "pasted text stays text and Enter sends it" do
    open_channel

    page.execute_script(<<~JS, COMPOSER)
      const data = new DataTransfer();
      data.setData("text/plain", "plain words from the clipboard");
      document.querySelector(arguments[0]).dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      );
    JS
    assert_selector COMPOSER, text: "plain words from the clipboard"
    assert_no_selector "#{COMPOSER} figure"

    find(COMPOSER).send_keys(:enter)
    within("#messages") { assert_selector "[data-message-id]", text: "plain words from the clipboard" }
    assert_empty @channel.messages.order(:id).last.content.embeds
  end

  private

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "#{COMPOSER}:focus"
  end

  def page_origin
    evaluate_script("location.origin")
  end

  def paste_file(editor, fixture, type, html: nil)
    bytes = Base64.strict_encode64(file_fixture(fixture).binread)
    page.execute_script(<<~JS, editor, bytes, type, html)
      const [selector, base64, type, html] = arguments;
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const data = new DataTransfer();
      if (html) data.setData("text/html", html);
      data.items.add(new File([bytes], "image", { type }));
      document.querySelector(selector).dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      );
    JS
  end

  def paste_html(editor, html)
    page.execute_script(<<~JS, editor, html)
      const data = new DataTransfer();
      data.setData("text/html", arguments[1]);
      document.querySelector(arguments[0]).dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      );
    JS
  end

  # Waits for the upload, sends with Enter and checks the message has the file
  def assert_sends_blob(editor, content_type)
    assert_selector "#{editor} #{UPLOADED_FIGURE}"
    assert_no_selector "#{editor} img[src^='https://media.tenor.com']"
    find(editor).send_keys(:enter)
    assert_no_selector "#{editor} figure"
    message = nil
    wait_until { (message = yield) && message.content.embeds.any? }
    assert_equal [ content_type ], message.content.embeds.map { |embed| embed.blob.content_type }
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
