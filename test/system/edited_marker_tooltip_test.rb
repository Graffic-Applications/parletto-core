require "application_system_test_case"

# Hovering "(edited)" tells when the message was last edited, as in Slack
# (PCORE-932), and a live edit moves that time on.
class EditedMarkerTooltipTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("edited-tooltip-system@example.com", "Edited Tooltip System")
    @other = create_user("edited-tooltip-other@example.com", "Edited Tooltip Other")
    @organization = create_organization("Edited Tooltip Org")
    @channel = create_channel("edited-tooltip-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    # Noon UTC: the same day in the browser's timezone, a Tuesday
    @message = Message.create!(user: @other, channel: @channel, content: "<div>Fixed the build</div>",
                               edited_at: Time.utc(2026, 12, 29, 12, 0))
    log_in_as(@user)
  end

  test "hovering (edited) shows when the message was last edited" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    marker = find("[data-message-id='#{@message.id}'] [data-edited-marker]", text: "(edited)")
    marker.hover
    tooltip = find("[role='tooltip']", text: /\AEdited Tuesday, December 29, 2026 at \d{1,2}:00/)
    first_label = tooltip.text

    # Someone edits it again: the marker tells the new time
    find("[data-message-id='#{@message.id}'] [data-message-time]").hover
    MessageEditService.update(message: @message, params: { content: "<div>Fixed the build, really</div>" },
                              user: @other, organization: @organization)
    within("[data-message-id='#{@message.id}']") { assert_text "Fixed the build, really" }

    find("[data-message-id='#{@message.id}'] [data-edited-marker]").hover
    assert_selector "[role='tooltip']", text: /\AEdited /
    assert_no_selector "[role='tooltip']", text: first_label
  end
end
