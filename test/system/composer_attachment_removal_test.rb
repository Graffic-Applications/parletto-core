require "application_system_test_case"

# PCORE-96: a pending image in the composer has a remove (x) button, and
# removing a pending upload (button or Backspace) deletes it on the server once
# the undo window has passed. Sending and undo must not delete it.
class ComposerAttachmentRemovalTest < ApplicationSystemTestCase
  UPLOADED_FIGURE = "trix-editor figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']".freeze

  def setup
    @created_objects = []
    @user = create_user("composer-removal@example.com", "Composer Removal")
    @organization = create_organization("Composer Removal Org")
    @channel = create_channel("composer-removal")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("trix-editor").click
  end

  test "the x on an image preview removes it and deletes the upload" do
    blob = insert_image

    find("#{UPLOADED_FIGURE} .attachment-delete").click

    assert_no_selector "trix-editor figure"
    # PCORE-120: it must leave Trix's document too, or the next render brings it back
    sleep 1
    assert_no_selector "trix-editor figure", wait: 0
    assert_equal 0, evaluate_script(%(document.querySelector("trix-editor").editor.getDocument().getAttachments().length))
    # Only DELETE /organizations/:id/files/:id purges it
    wait_until { !ActiveStorage::Blob.exists?(blob.id) }
  end

  test "undo after the x brings the image back and keeps the upload" do
    blob = insert_image
    find("#{UPLOADED_FIGURE} .attachment-delete").click
    assert_no_selector "trix-editor figure"

    page.execute_script(%(document.querySelector("trix-editor").editor.undo()))

    assert_selector UPLOADED_FIGURE
    sleep 6 # past the undo window
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "Backspace removes a pending image and deletes the upload" do
    blob = insert_image

    # Trix may select the attachment on the first Backspace
    find("trix-editor").send_keys(:backspace)
    find("trix-editor").send_keys(:backspace) if has_selector?("trix-editor figure", wait: 0.5)

    assert_no_selector "trix-editor figure"
    wait_until { !ActiveStorage::Blob.exists?(blob.id) }
  end

  test "undo after Backspace keeps the upload" do
    blob = insert_image
    find("trix-editor").send_keys(:backspace)
    find("trix-editor").send_keys(:backspace) if has_selector?("trix-editor figure", wait: 0.5)
    assert_no_selector "trix-editor figure"

    page.execute_script(%(document.querySelector("trix-editor").editor.undo()))

    assert_selector UPLOADED_FIGURE
    sleep 6 # past the undo window
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "sending a message with an image keeps the upload" do
    find("trix-editor").send_keys("with a picture")
    blob = insert_image
    find("trix-editor").send_keys(:enter)

    within("#messages") { assert_text "with a picture" }
    sleep 6 # past the undo window
    assert ActiveStorage::Blob.exists?(blob.id)
    assert_equal [ blob ], @channel.messages.order(:id).last.content.embeds.map(&:blob)
  end

  private

  # Inserts an image the way a drop or paste does, waits for its upload
  def insert_image
    png = Base64.strict_encode64(file_fixture("avatar.png").binread)
    count = ActiveStorage::Blob.count
    page.execute_script(<<~JS)
      const bytes = Uint8Array.from(atob("#{png}"), (c) => c.charCodeAt(0));
      const file = new File([bytes], "avatar.png", { type: "image/png" });
      document.querySelector("trix-editor").editor.insertFile(file);
    JS
    assert_selector UPLOADED_FIGURE
    wait_until { ActiveStorage::Blob.count == count + 1 }
    ActiveStorage::Blob.order(:id).last
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
