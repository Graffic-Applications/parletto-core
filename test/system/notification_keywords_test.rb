require "application_system_test_case"

# PCORE-253: add a keyword in Settings → Notifications; a teammate's message
# with it raises the channel's badge live, lists it in Your Mentions, and
# marks the word in the message.
class NotificationKeywordsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("keywords-system@example.com", "Kira Keywords")
    @teammate = create_user("keywords-system-mate@example.com", "Theo Teammate")
    @organization = create_organization("Keywords Org")
    @created_objects << OrganizationMembership.create!(user: @teammate, organization: @organization, role: "member")
    @channel = create_channel("releases")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @teammate, channel: @channel)
  end

  test "a message with a new keyword raises the badge, lists it in mentions and is highlighted" do
    log_in_as(@user)
    visit user_settings_notifications_path
    within("section[aria-labelledby='notification-keywords-heading']") do
      assert_text "Messages with these words notify you like an @mention"
      fill_in "New keyword", with: "Deploy"
      click_button "Add keyword"
      assert_selector "ul[aria-label='Your keywords'] li", text: "deploy"
      assert_text "1 of 20 keywords"
    end
    assert_equal [ "deploy" ], @user.notification_keywords.pluck(:keyword)

    visit "/organizations/#{@organization.id}"
    nav = "nav[aria-label='Channels and direct messages']"
    assert_selector "#{nav} a", text: "releases"
    assert_no_selector "#{nav} a:has(span.sr-only)", text: "releases"

    MessageCreationService.create(params: { content: "<div>Ready to DEPLOY the release?</div>" },
      user: @teammate, channel: @channel, organization: @organization)

    assert_selector "#{nav} a:has(span.sr-only)", text: /releases\s*1/
    assert_equal 1, @user.mentions.count

    visit "/organizations/#{@organization.id}/mentions"
    assert_selector "mark.keyword-highlight", text: "DEPLOY"

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "mark.keyword-highlight", text: "DEPLOY"
  end
end
