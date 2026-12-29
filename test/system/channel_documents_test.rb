require "application_system_test_case"

# The channel's Docs tab: members make documents, see them listed and open
# one to edit it. A member who started editing the version before another's
# save gets the 409 when saving and reloads the newer version with their own
# text kept to copy.
class ChannelDocumentsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("documents-system@example.com", "Docs System")
    @other = create_user("documents-system-other@example.com", "Docs Other")
    @organization = create_organization("Docs Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("docs-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
  end

  def docs_path(document = nil)
    organization_organization_channel_path(@organization, @channel, tab: "docs", doc: document&.id)
  end

  def editor
    find("trix-editor[aria-label='Document']")
  end

  # The editor focuses itself with the caret after the loaded text
  def append_to_document(text, after: "")
    assert_selector "trix-editor[aria-label='Document']:focus", text: after
    editor.send_keys(text)
  end

  def open_from_list(title)
    within("[aria-label='Channel docs']") { find("button", text: title).click }
    assert_selector "[data-testid=document-title]", text: title
  end

  test "a member makes two documents, edits one, sees both in the list and opens the other on a phone" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("[role=tab]", text: "Docs").click
    assert_selector "[role=tab][aria-selected=true]", text: "Docs"
    assert_text "Keep notes, plans and links for everyone in this channel in docs."

    click_button "New document"
    title = find_field("Title", with: "Untitled")
    assert_equal title, page.active_element, "the new document's title takes the focus"
    title.fill_in(with: "Release plan")
    editor.click
    editor.send_keys("Ship on Friday")
    click_button "Save"
    within("[data-testid=document-body]") { assert_text "Ship on Friday" }
    assert_selector "[data-testid=document-title]", text: "Release plan"

    click_button "All docs"
    click_button "New document"
    find_field("Title", with: "Untitled").fill_in(with: "Meeting notes")
    editor.click
    editor.send_keys("Agenda")
    click_button "Save"
    within("[data-testid=document-body]") { assert_text "Agenda" }

    # Edit the first one again
    click_button "All docs"
    open_from_list("Release plan")
    click_button "Edit"
    append_to_document(", after QA", after: "Ship on Friday")
    click_button "Save"
    within("[data-testid=document-body]") { assert_text "Ship on Friday, after QA" }

    click_button "All docs"
    within("[aria-label='Channel docs']") do
      assert_equal [ "Release plan", "Meeting notes" ], all("li .font-medium").map(&:text)
      assert_text "Last edited by Docs System", count: 2
    end
    release, notes = @channel.documents.to_a
    assert_equal [ [ "Release plan", 3 ], [ "Meeting notes", 2 ] ], [ [ release.title, release.lock_version ], [ notes.title, notes.lock_version ] ]

    # The other member, on a phone, opens the other document
    using_session(:phone) do
      page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
      log_in_as(@other)
      visit organization_organization_channel_path(@organization, @channel)

      find("[role=tab]", text: "Messages").send_keys(:arrow_right)
      assert_selector "[role=tab][aria-selected=true]", text: "Docs"
      within("[aria-label='Channel docs']") { assert_selector "li", count: 2 }
      open_from_list("Meeting notes")
      within("[data-testid=document-body]") { assert_text "Agenda" }
      assert_current_path(/tab=docs&doc=#{notes.id}/)
      assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, 390, "the page doesn't scroll sideways"

      click_button "Edit"
      editor
      assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, 390
      page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    end
  end

  test "a stale save gets the 409, reloads and keeps the text to copy" do
    document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Runbook", body: "<div>Release runbook</div>")
    log_in_as(@user)
    visit docs_path(document)
    within("[data-testid=document-body]") { assert_text "Release runbook" }

    # A second member opens the editor on version 1...
    using_session(:other) do
      log_in_as(@other)
      visit docs_path(document)
      within("[data-testid=document-body]") { assert_text "Release runbook" }
      click_button "Edit"
      append_to_document(" and my notes", after: "Release runbook")
    end

    # ...while the first saves version 2
    click_button "Edit"
    append_to_document(" step 2", after: "Release runbook")
    click_button "Save"
    within("[data-testid=document-body]") { assert_text "Release runbook step 2" }

    using_session(:other) do
      # The cable announces the newer version to the open editor
      assert_selector "[data-testid=document-update-hint]", text: "Someone else saved a newer version"
      click_button "Save"

      within("[data-testid=document-conflict][role=alert]") do
        assert_text "Docs System saved this document while you were editing"
        click_button "Reload"
      end

      within("[data-testid=document-body]") { assert_text "Release runbook step 2" }
      assert_field "Your unsaved text", with: "Release runbook and my notes"
      assert_button "Copy my text"
    end

    assert_equal [ 2, 1 ], document.revisions.newest_first.pluck(:version)

    # The history lists both versions and opens the first one
    click_button "History"
    within("[role=dialog]") do
      assert_selector "li", count: 2
      click_button text: /Version 1/
      within("[data-testid=document-revision-body]") do
        assert_text "Release runbook"
        assert_no_text "step 2"
      end
    end
  end

  test "an archived channel's documents read but can't be edited, made or deleted" do
    document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Kept", body: "<div>Kept notes</div>")
    @channel.update!(archived_at: Time.current)
    log_in_as(@user)

    visit docs_path
    assert_text "This channel is archived, so its docs can't be edited."
    assert_no_button "New document"
    open_from_list("Kept")

    within("[data-testid=document-body]") { assert_text "Kept notes" }
    assert_no_button "Edit"
    assert_no_button "Delete"
    assert_current_path(/doc=#{document.id}/)
  end

  test "an old Canvas link opens the Docs tab, where the upgraded canvas is a document" do
    ChannelDocument.save_canvas_edit!(channel: @channel, user: @other, body: "<div>Old canvas</div>", base_version: 0)
    log_in_as(@user)

    visit organization_organization_channel_path(@organization, @channel, tab: "canvas")

    assert_selector "[role=tab][aria-selected=true]", text: "Docs"
    open_from_list("Canvas")
    within("[data-testid=document-body]") { assert_text "Old canvas" }
  end

  test "whoever made a document deletes it, and it leaves the list" do
    ChannelDocument.create_for!(channel: @channel, user: @other, title: "Scratch", body: "<div>Draft</div>")
    ChannelDocument.create_for!(channel: @channel, user: @user, title: "Theirs", body: "<div>Theirs</div>")
    # Not the channel's creator or an owner
    log_in_as(@other)
    visit docs_path

    open_from_list("Scratch")
    click_button "Delete"
    within("[role=dialog]") { click_button "Delete" }

    within("[aria-label='Channel docs']") do
      assert_selector "li", count: 1
      assert_no_text "Scratch"
    end
    open_from_list("Theirs")
    assert_no_button "Delete"
  end
end
