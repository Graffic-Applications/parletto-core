require "application_system_test_case"

# The channel's Canvas tab: a member writes the canvas; another member,
# who started editing the version before, gets the 409 when saving and
# reloads the newer version with their own text kept to copy.
class ChannelCanvasSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("canvas-system@example.com", "Canvas System")
    @other = create_user("canvas-system-other@example.com", "Canvas Other")
    @organization = create_organization("Canvas Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("canvas-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
  end

  def canvas_path
    organization_organization_channel_path(@organization, @channel, tab: "canvas")
  end

  def editor
    find("trix-editor[aria-label='Canvas']")
  end

  # The editor focuses itself with the caret after the loaded text
  def append_to_canvas(text, after: "")
    assert_selector "trix-editor[aria-label='Canvas']:focus", text: after
    editor.send_keys(text)
  end

  test "a member writes the canvas; a stale save gets the 409, reloads and keeps the text to copy" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("[role=tab]", text: "Canvas").click
    assert_selector "[role=tab][aria-selected=true]", text: "Canvas"
    assert_text "No one has written in this canvas yet"

    click_button "Edit canvas"
    append_to_canvas("Release runbook")
    click_button "Save"

    within("[data-testid=canvas-body]") { assert_text "Release runbook" }
    assert_selector "[data-testid=canvas-last-edited]", text: /Last edited by Canvas System, /
    assert_equal 1, @channel.reload.canvas.lock_version

    # A second member opens the editor on version 1...
    using_session(:other) do
      log_in_as(@other)
      visit canvas_path
      within("[data-testid=canvas-body]") { assert_text "Release runbook" }
      click_button "Edit canvas"
      append_to_canvas(" and my notes", after: "Release runbook")
    end

    # ...while the first saves version 2
    click_button "Edit canvas"
    append_to_canvas(" step 2", after: "Release runbook")
    click_button "Save"
    within("[data-testid=canvas-body]") { assert_text "Release runbook step 2" }

    using_session(:other) do
      # The cable announces the newer version to the open editor
      assert_selector "[data-testid=canvas-update-hint]", text: "Someone else saved a newer version"
      click_button "Save"

      within("[data-testid=canvas-conflict][role=alert]") do
        assert_text "Canvas System saved this canvas while you were editing"
        click_button "Reload"
      end

      sleep 1
    within("[data-testid=canvas-body]") { assert_text "Release runbook step 2" }
      assert_field "Your unsaved text", with: "Release runbook and my notes"
      assert_button "Copy my text"
    end

    assert_equal 2, @channel.reload.canvas.lock_version
    assert_equal [ 2, 1 ], @channel.canvas.revisions.newest_first.pluck(:version)

    # The history lists both versions and opens the first one
    click_button "History"
    within("[role=dialog]") do
      assert_selector "li", count: 2
      click_button text: /Version 1/
      within("[data-testid=canvas-revision-body]") do
        assert_text "Release runbook"
        assert_no_text "step 2"
      end
    end
  end

  test "an archived channel's canvas reads but can't be edited" do
    ChannelCanvas.save_edit!(channel: @channel, user: @other, body: "<div>Kept notes</div>", base_version: 0)
    @channel.update!(archived_at: Time.current)
    log_in_as(@user)

    visit canvas_path

    within("[data-testid=canvas-body]") { assert_text "Kept notes" }
    assert_text "This channel is archived, so its canvas can't be edited."
    assert_no_button "Edit canvas"
  end

  test "the canvas fits a phone and the tabs work from the keyboard" do
    ChannelCanvas.save_edit!(channel: @channel, user: @other, body: "<div>#{"Plans and notes " * 40}</div>", base_version: 0)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)

    messages_tab = find("[role=tab]", text: "Messages")
    messages_tab.send_keys(:arrow_right)

    assert_selector "[role=tab][aria-selected=true]", text: "Canvas"
    within("[data-testid=canvas-body]") { assert_text "Plans and notes" }
    assert_current_path(/tab=canvas/)
    page_width = page.evaluate_script("document.documentElement.scrollWidth")
    assert_operator page_width, :<=, 390, "the page doesn't scroll sideways"

    click_button "Edit canvas"
    editor
    page_width = page.evaluate_script("document.documentElement.scrollWidth")
    assert_operator page_width, :<=, 390
  end
end
