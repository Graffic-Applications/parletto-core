require "application_system_test_case"

# PCORE-223: an admin creates @designers in organization settings, then
# mentions it from the composer's suggestions and sees it highlighted.
class UserGroupMentionsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("group-mention-system@example.com", "Group Mention Admin")
    @ana = create_user("group-mention-ana@example.com", "Ana Grouped")
    @ben = create_user("group-mention-ben@example.com", "Ben Ungrouped")
    @organization = create_organization("Group Mention Org")
    OrganizationMembership.create!(user: @ana, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @ben, organization: @organization, role: "member")
    @channel = create_channel("design-room")
    [ @user, @ana, @ben ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    log_in_as(@user)
  end

  test "create a group in settings, mention it and see the highlight" do
    visit organization_organization_settings_groups_path(@organization)
    assert_text "Mention everyone in a group at once with @handle"
    click_button "New group"

    within("[role='dialog']") do
      fill_in "Handle", with: "designers"
      fill_in "Display name", with: "Design team"
      check "Ana Grouped"
      click_button "Save group"
    end
    assert_no_selector "[role='dialog']"
    within("ul[aria-label='User groups']") do
      assert_text "@designers"
      assert_text "1 member: Ana Grouped"
    end

    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Review ", "@desi")

    within("[role='listbox'][aria-label='Mention suggestions']") do
      assert_text "Design team · 1 member"
      # Type in the same action as the click, like a fast typist: the
      # trailing space used to be added later, after the "p" (PCORE-238)
      option = find("[role='option'][data-mention-group='designers']")
      page.driver.browser.action.click(option.native).send_keys("please").perform
    end
    assert_no_selector "[role='listbox']"
    # Trix's document, before sending: a wrong caret shows up here. (The
    # rendered text looked right even when the document had "￼p\nlease".)
    assert_equal "Review \u{FFFC} please\n",
      page.evaluate_script("arguments[0].editor.getDocument().toString()", composer)

    composer.send_keys(:enter)

    within("#messages") do
      assert_selector "span.mention[data-mention-group='designers']", text: "@designers"
      assert_text "@designers please"
    end
    message = @channel.messages.where(user: @user).last
    assert_equal [ @ana.id ], message.mentions.pluck(:user_id)
  end
end
