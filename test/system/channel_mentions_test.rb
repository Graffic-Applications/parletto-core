require "application_system_test_case"

# PCORE-218: @channel and @here are offered first in a channel's mention
# suggestions, and picking one posts a highlighted mention of every member.
class ChannelMentionsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("channel-mention-system@example.com", "Channel Mention Author")
    @other = create_user("channel-mention-other@example.com", "Channel Mention Other")
    @organization = create_organization("Channel Mention Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("mention-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    log_in_as(@user)
  end

  test "picking @channel from the suggestions posts a highlighted mention of every member" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Standup ", "@")

    within("[role='listbox'][aria-label='Mention suggestions']") do
      options = all("[role='option']")
      assert_equal "channel", options[0]["data-mention-keyword"]
      assert_equal "here", options[1]["data-mention-keyword"]
      assert_text "Notify everyone in this channel"
      assert_text "Notify everyone online"
      find("[role='option'][data-mention-keyword='channel']").click
    end
    assert_no_selector "[role='listbox']"

    composer.send_keys("now", :enter)

    within("#messages") do
      assert_selector "span.mention[data-mention-keyword='channel']", text: "@channel"
      assert_text "now"
    end
    message = @channel.messages.where(user: @user).last
    assert_equal [ @other.id ], message.mentions.pluck(:user_id)
  end
end
