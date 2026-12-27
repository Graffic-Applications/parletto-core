require "application_system_test_case"

# Set "Remind me" on a message from its menu, see it under
# Reminders on the Saved page, and get the toast when it comes due. Or set
# it on a saved message's row on the Saved page, and cancel it there.
class MessageRemindersSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("reminders-system@example.com", "Reminders System")
    @author = create_user("reminders-system-author@example.com", "Rita Author")
    @organization = create_organization("Reminders Org")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("reminders-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @author, channel: @channel)
    @message = Message.create!(user: @author, channel: @channel, content: "<div>Renew the domain before Friday</div>")
    log_in_as(@user)
  end

  test "sets a reminder from the message menu, lists it, and shows the toast when it is due" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    row = find("#messages [data-message-id='#{@message.id}']")
    choose_message_action(row, "Remind me")
    within("[role='menu'][aria-label='Remind me']") do
      find("[role='menuitem']", text: "In 20 minutes").click
    end

    assert_text "Reminder set for"
    reminder = MessageReminder.sole
    assert_equal [ @user, @message ], [ reminder.user, reminder.message ]
    assert_in_delta 20.minutes.from_now, reminder.remind_at, 1.minute

    find("nav a[href='#{organization_organization_saved_messages_path(@organization)}']").click
    within("[aria-label='Reminders']") do
      assert_selector "li", text: "Renew the domain before Friday"
      assert_text "Rita Author"
    end

    # Deliver it as the scheduled job would, once its 20 minutes are over
    travel 21.minutes do
      DeliverMessageRemindersJob.perform_now(reminder)
    end

    assert_text "Reminder: Rita Author: Renew the domain before Friday"
    assert reminder.reload.delivered_at.present?
    # Delivered, so no longer pending
    assert_no_selector "[aria-label='Reminders']"

    # The toast slides up into the stack, and hovering it spreads the stack
    # out; a click aimed mid-slide lands beside the button
    toast = find("[data-sonner-toast]", text: "Reminder: Rita Author")
    toast.hover
    wait_until_still(toast)
    within(toast) { click_button "View message" }
    assert_current_path organization_organization_channel_path(@organization, @channel, message: @message.id)
    assert_selector "#messages [data-message-id='#{@message.id}'][data-link-highlight]"
  end

  # Slack's Later (PCORE-819): Remind me on a Saved row, Cancel on the same row
  test "sets a reminder from a saved message's row and cancels it there" do
    SavedMessage.create!(user: @user, message: @message)
    visit organization_organization_saved_messages_path(@organization)

    row_selector = "[aria-label='Saved messages'] li"
    row = find(row_selector, text: "Renew the domain before Friday")
    # On desktop the button shows on hover
    row.hover
    row.find("button[aria-label='Remind me']").click
    within("[role='menu'][aria-label='Remind me']") do
      find("[role='menuitem']", text: "In 1 hour").click
    end

    assert_text "Reminder set for"
    reminder = MessageReminder.sole
    assert_equal [ @user, @message ], [ reminder.user, reminder.message ]
    assert_in_delta 1.hour.from_now, reminder.remind_at, 1.minute

    # The row says when it is due, and the Reminders list above leaves it out
    row = find(row_selector, text: /Due (today|tomorrow) at/)
    assert_no_selector "[aria-label='Reminders']"
    assert_no_selector "#{row_selector} button[aria-label='Remind me']"

    row.find("button[aria-label='Cancel reminder']").click
    assert_text "Reminder cancelled"
    assert_no_selector row_selector, text: "Due"
    assert_selector "#{row_selector} button[aria-label='Remind me']", visible: :all
    assert_not MessageReminder.exists?
  end
end
