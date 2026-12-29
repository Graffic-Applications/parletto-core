require "application_system_test_case"

# Comments on a channel document's text: a member selects a sentence and
# comments, the document's author hears of it and replies, and the reply
# reaches the commenter's open document live. On a phone it's two taps:
# select (a long press), then Comment, and the thread opens in a sheet.
class DocumentCommentsSystemTest < ApplicationSystemTestCase
  SENTENCE = "We ship the beta in May."

  def setup
    @created_objects = []
    @user = create_user("doc-comments-author@example.com", "Ada Author")
    @other = create_user("doc-comments-reader@example.com", "Rex Reader")
    @organization = create_organization("Doc Comments Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("doc-comments-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Launch plan",
      body: "<div>#{SENTENCE} Marketing follows in June.</div>")
  end

  def document_path
    organization_organization_channel_path(@organization, @channel, tab: "docs", doc: @document.id)
  end

  # Selects +text+ in the document as a drag or a long press would
  def select_in_document(text)
    within("[data-testid=document-body]") { assert_text text }
    selected = execute_script(<<~JS, text)
      const body = document.querySelector("[data-testid=document-body]");
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const index = node.data.indexOf(arguments[0]);
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + arguments[0].length);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
      }
      return false;
    JS
    assert selected, "#{text} is in the document"
  end

  def highlight
    find("[data-testid=document-body] mark.document-comment-highlight", exact_text: SENTENCE)
  end

  test "a reader comments on a sentence, the author is told and replies, and the reply arrives live" do
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }

    using_session(:reader) do
      log_in_as(@other)
      visit document_path
      within("aside[aria-label=Comments]") { assert_text "Select text in the document to comment on it." }
      select_in_document(SENTENCE)
      find("[data-testid=document-comment-button]").click
      within("[data-testid=new-document-comment]") do
        assert_text SENTENCE
        fill_in "Comment", with: "Is May realistic?"
        click_button "Comment"
      end
      within("aside[aria-label=Comments]") do
        assert_selector "[data-testid=document-comment-thread]", text: "Is May realistic?"
      end
      assert_selector "mark.document-comment-highlight.is-active", exact_text: SENTENCE
    end
    thread = DocumentCommentThread.sole
    assert_equal SENTENCE, thread.quoted_text

    # The toast, since another page is open; Open goes to the thread
    within("[data-sonner-toast]", text: "Rex Reader commented on Launch plan") do
      assert_text "Is May realistic?"
      click_button "Open"
    end
    assert_current_path(/doc=#{@document.id}&comment=#{thread.id}/)
    assert_selector "mark.document-comment-highlight.is-active", exact_text: SENTENCE
    within("[data-thread-card='#{thread.id}']") do
      fill_in "Reply", with: "Yes, the build is green"
      click_button "Reply"
      assert_text "Yes, the build is green"
    end

    using_session(:reader) do
      within("[data-thread-card='#{thread.id}']") do
        assert_text "Ada Author"
        assert_text "Yes, the build is green"
        click_button "Resolve"
      end
      assert_no_selector "mark.document-comment-highlight"
      assert_text "No comments yet."
      check "Show resolved"
      within("[data-thread-card='#{thread.id}']") { assert_text "Resolved by Rex Reader" }
    end

    # Resolved for the author too, live
    assert_no_selector "mark.document-comment-highlight"
  end

  test "on a phone: select, then Comment, writes in a sheet; tapping the highlight opens the thread" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@other)
    visit document_path
    assert_no_selector "aside[aria-label=Comments]"

    select_in_document(SENTENCE)
    button = find("[data-testid=document-comment-button]")
    assert_operator button.native.size.height, :>=, 44
    button.click
    within("[role=dialog]") do
      assert_text "Launch plan"
      fill_in "Comment", with: "Too soon?"
      click_button "Comment"
      assert_selector "[data-testid=document-comment-thread]", text: "Too soon?"
      heights = all("button", text: /Resolve|Close/).map { |b| b.native.size.height }
      assert heights.all? { |height| height >= 44 }, "44px rows on a phone: #{heights}"
      find("button", text: "Close", visible: :all).click
    end
    assert_no_selector "[role=dialog]"
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, 390, "the page doesn't scroll sideways"

    highlight.click
    within("[role=dialog]") do
      assert_selector "[data-thread-card].ring-2", text: "Too soon?"
    end
  ensure
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
  end

  test "an edit that removes the sentence shows the thread as original text changed" do
    thread = @document.comment_threads.create!(author: @other, quoted_text: SENTENCE, start_offset: 3, end_offset: 27)
    thread.comments.create!(author: @other, body: "Is May realistic?")
    @document.save_edit!(user: @user, base_version: 1, body: "<div>Marketing follows in June.</div>")

    log_in_as(@user)
    visit document_path
    within("[data-thread-card='#{thread.id}']") do
      assert_selector "[data-testid=comment-text-changed]", text: "Original text changed"
      assert_text SENTENCE
    end
    assert_no_selector "mark.document-comment-highlight"
  end
end
