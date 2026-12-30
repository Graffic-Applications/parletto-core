require "application_system_test_case"

# A photo shared from another app (the installed web app's share target
# POSTs to /share, where the service worker keeps it) opens "Share to…", which
# uploads it through the composer's upload. Picking a channel puts the photo
# and text in its composer, unsent, and sending posts it there, for the
# channel's members only (PCORE-688).
class ShareTargetSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("share-system@example.com", "Share Sender")
    @organization = create_organization("Share System Org")
    @channel = Channel.create!(name: "photos", kind: :private_channel,
      organization: @organization, created_by: @user)
    @created_objects << @channel
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "share a photo to a channel from the share sheet" do
    channel_path = organization_organization_channel_path(@organization, @channel)
    visit channel_path
    assert_selector "main", style: { transform: "none" }

    # The installed app's service worker, controlling the page. The app
    # registers it too, and under load a page whose load began while the
    # worker was installing misses its claim and is never controlled
    # (PCORE-901), so once the worker is active, load the page again under it.
    page.execute_script(<<~JS)
      navigator.serviceWorker.register("/service-worker.js")
        .catch((error) => { window.__shareWorkerError = String(error); });
    JS
    wait_until(timeout: 20) do
      error = page.evaluate_script("window.__shareWorkerError")
      flunk "The service worker didn't register: #{error}" if error
      page.evaluate_async_script(<<~JS)
        const done = arguments[0];
        navigator.serviceWorker.getRegistration().then((r) => done(!!(r && r.active)), () => done(false));
      JS
    end
    unless page.evaluate_script("!!navigator.serviceWorker.controller")
      visit channel_path
      assert_selector "main", style: { transform: "none" }
    end
    wait_until(timeout: 20) { page.evaluate_script("!!navigator.serviceWorker.controller") }

    # What the system share sheet does: a multipart POST to the manifest's
    # share_target action, without the page's CSRF token. No blob is made
    # until the screen uploads it.
    blobs_before = ActiveStorage::Blob.count
    page.execute_script(<<~JS)
      const form = document.createElement("form");
      form.id = "share-sheet";
      form.action = "/share";
      form.method = "post";
      form.enctype = "multipart/form-data";
      form.style.cssText = "position:fixed;top:0;left:0;z-index:99999;background:white";
      form.innerHTML = '<textarea name="text">Sunset tonight</textarea>' +
        '<input type="file" name="files" id="share-files">';
      document.body.appendChild(form);
    JS
    attach_file "share-files", file_fixture("avatar.png")
    page.execute_script("document.getElementById('share-sheet').submit()")

    assert_text "Share to…"
    assert_current_path "/organizations/#{@organization.id}/share"
    within("section[aria-label='Shared items']") do
      assert_text "avatar.png"
      assert_text "Sunset tonight"
    end
    fill_in "Search channels and people", with: "pho"
    within("ul[aria-label='Conversations']") { click_button "photos" }

    assert_current_path organization_organization_channel_path(@organization, @channel)
    editor = find("trix-editor[input='message_content_#{@channel.id}']")
    within(editor) { assert_selector "figure[data-trix-attachment] img" }
    assert_includes page.evaluate_script(
      "document.querySelector(\"trix-editor[input='message_content_#{@channel.id}']\").editor.getDocument().toString()"
    ), "Sunset tonight"
    # Unsent until the user sends it
    assert_equal 0, @channel.messages.count

    editor.send_keys(:enter)

    within("main") do
      assert_text "Sunset tonight"
      assert_selector "img"
    end
    # The list shows the message before the server has saved it
    wait_until { @channel.messages.exists? }
    message = @channel.messages.order(:id).last
    blob = message.content.embeds.map(&:blob).sole
    assert_equal "avatar.png", blob.filename.to_s
    # Embedded in the private channel's message: its members see it, the
    # channel checks on /uploads and downloads cover it
    assert_equal [ @channel.id ], blob.attachments.map { |a| a.record.record.channel_id }
    assert_equal blobs_before + 1, ActiveStorage::Blob.count
    assert_equal @user.id, blob.metadata["uploaded_by_id"]
    # Taken once: reopening the channel doesn't put it back, and the service
    # worker's copy is gone
    assert_nil page.evaluate_script("sessionStorage.getItem('parletto:share')")
    assert_equal false, page.evaluate_async_script(
      "caches.has('parletto-share').then(arguments[0])"
    )
  end

  # The Android app opens /share for a share (PCORE-691), signed out too.
  # Sign-in came back to the dashboard instead, and on a phone the screen
  # stayed behind the sidebar.
  test "signed out on a phone, sign-in returns to the Share to… screen" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride",
      width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    # Signed out from a page without the app, whose own signed-out handling
    # would navigate meanwhile
    visit "/up"
    page.driver.browser.manage.delete_all_cookies

    # What the screen keeps once the share is read, in this tab
    page.execute_script("sessionStorage.setItem('parletto:share', JSON.stringify(" \
      "{ title: null, text: 'https://example.com', url: null, files: [], errors: [] }))")
    visit "/share"
    assert_current_path login_path

    fill_in "email", with: @user.email
    fill_in "password", with: "parletto-demo-42"
    click_button "Login"

    assert_current_path "/organizations/#{@organization.id}/share"
    within("section[aria-label='Shared items']") { assert_text "https://example.com" }
    within("ul[aria-label='Conversations']") { click_button "photos" }
    assert_current_path organization_organization_channel_path(@organization, @channel)
    within("trix-editor[input='message_content_#{@channel.id}']") { assert_text "https://example.com" }
  end

  private

  def wait_until(timeout: Capybara.default_max_wait_time)
    deadline = Time.current + timeout
    until yield
      raise "timed out" if Time.current > deadline

      sleep 0.05
    end
  end
end
