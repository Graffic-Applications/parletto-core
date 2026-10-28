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
    hold_undo_window
    find("#{UPLOADED_FIGURE} .attachment-delete").click
    assert_no_selector "trix-editor figure"
    assert_equal 1, held_deletions, "the removal should wait for the undo window"

    page.execute_script(%(document.querySelector("trix-editor").editor.undo()))

    assert_selector UPLOADED_FIGURE
    end_undo_window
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
    hold_undo_window
    find("trix-editor").send_keys(:backspace)
    find("trix-editor").send_keys(:backspace) if has_selector?("trix-editor figure", wait: 0.5)
    assert_no_selector "trix-editor figure"
    assert_equal 1, held_deletions, "the removal should wait for the undo window"

    page.execute_script(%(document.querySelector("trix-editor").editor.undo()))

    assert_selector UPLOADED_FIGURE
    end_undo_window
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "sending a message with an image keeps the upload" do
    find("trix-editor").send_keys("with a picture")
    blob = insert_image
    hold_undo_window
    find("trix-editor").send_keys(:enter)

    within("#messages") { assert_text "with a picture" }
    end_undo_window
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

  # The undo window is a timer set while the composer handles
  # trix-attachment-remove. Hold such timers until end_undo_window, so a slow
  # machine can't run out the window before the test undoes (PCORE-185), and
  # record the DELETE requests the page sends.
  def hold_undo_window
    page.execute_script(<<~JS)
      const held = new Map();
      const deletes = [];
      let removing = false;
      let nextId = -1;
      const setTimeout = window.setTimeout;
      const clearTimeout = window.clearTimeout;
      const fetch = window.fetch;
      window.addEventListener("trix-attachment-remove", () => { removing = true; }, true);
      window.addEventListener("trix-attachment-remove", () => { removing = false; });
      window.setTimeout = function (callback, delay, ...args) {
        if (!removing) return setTimeout.apply(this, arguments);
        const id = nextId--;
        held.set(id, () => callback(...args));
        return id;
      };
      window.clearTimeout = function (id) {
        held.delete(id);
        return clearTimeout.apply(this, arguments);
      };
      window.fetch = function (url, init) {
        const request = fetch.apply(this, arguments);
        if (init?.method === "DELETE") {
          const sent = { url: String(url), stack: new Error().stack, done: false };
          deletes.push(sent);
          request.finally(() => { sent.done = true; }).catch(() => {});
        }
        return request;
      };
      window.undoWindow = {
        held: () => held.size,
        end: () => { const callbacks = [...held.values()]; held.clear(); callbacks.forEach((c) => c()); },
        deletes: () => deletes.map(({ url, stack, done }) => ({ url, stack, done })),
      };
    JS
  end

  # Deletions waiting for the undo window to pass
  def held_deletions
    evaluate_script("window.undoWindow.held()")
  end

  # Lets the undo window pass, then checks the page asked to delete nothing
  def end_undo_window
    page.execute_script("window.undoWindow.end()")
    wait_until { evaluate_script("window.undoWindow.deletes()").all? { |sent| sent["done"] } }
    deletes = evaluate_script("window.undoWindow.deletes()")
    assert_empty deletes, -> { "the page deleted uploads:\n#{deletes.map { |sent| "#{sent["url"]}\n#{sent["stack"]}" }.join("\n")}" }
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
