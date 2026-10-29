require "application_system_test_case"

# PCORE-244: a member sets a title and pronouns in Settings → About Me. Others
# see them in the user popover, and the owner sees the title in the members
# list. Blank ones show nothing.
class ProfileTitlePronounsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @olive = @user = create_user("profile-olive@example.com", "Olive Owner")
    @bruno = create_user("profile-bruno@example.com", "Bruno Member")
    @organization = create_organization("Profile Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "profile-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @bruno, channel: @channel, content: "<div>Hello from Bruno</div>")
  end

  test "title and pronouns set in settings show in the popover and the members list" do
    log_in_as(@bruno)
    visit user_settings_about_path
    assert_text "Teammates see your title and pronouns next to your name."
    fill_in "Title", with: "  Backend engineer "
    fill_in "Pronouns", with: "he/him"
    click_button "Save Changes"
    assert_text "Profile updated successfully"
    assert_equal "Backend engineer", @bruno.reload.title
    assert_equal "he/him", @bruno.pronouns

    using_session(:olive) do
      log_in_as(@olive)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Hello from Bruno"
      find("div.w-9.h-9.cursor-pointer", text: "B").hover
      assert_selector "[data-testid='user-popover-pronouns']", text: "he/him"
      assert_selector "[data-testid='user-popover-title']", text: "Backend engineer"

      visit organization_organization_settings_members_path(@organization)
      assert_selector "[data-testid='member-title']", text: "Backend engineer", count: 1
    end

    # Cleared: nothing shows
    fill_in "Title", with: ""
    fill_in "Pronouns", with: " "
    click_button "Save Changes"
    assert_text "Profile updated successfully"
    assert_nil @bruno.reload.title
    assert_nil @bruno.pronouns

    using_session(:olive) do
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Hello from Bruno"
      find("div.w-9.h-9.cursor-pointer", text: "B").hover
      assert_text "Send direct message"
      assert_no_selector "[data-testid='user-popover-pronouns']"
      assert_no_selector "[data-testid='user-popover-title']"
    end
  end
end
