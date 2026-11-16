require "application_system_test_case"

# Edits and deletes made while the viewer's cable was down (the app in the
# background, the network gone) show once it reconnects, without a reload.
class ReconnectCatchUpSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("reconnect-viewer@example.com", "Reconnect Viewer")
    @organization = create_organization("Reconnect Org")
    @author = create_user("reconnect-author@example.com", "Reconnect Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("reconnect-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }

    @messages = [ "First words", "Second words", "Third words" ].map do |text|
      MessageCreationService.create(params: { content: "<div>#{text}</div>" },
        user: @author, channel: @channel, organization: @organization)
    end
  end

  # What the viewer would have been sent goes nowhere: they were offline
  def while_disconnected(&block)
    NotificationBroadcaster.stub(:deliver, nil) do
      NotificationBroadcaster.stub(:deliver_to_users, nil, &block)
    end
  end

  # The server drops the socket; the client reconnects on its own
  def drop_cable_connections
    ActionCable.server.connections.each { |connection| connection.close(reason: "test", reconnect: true) }
  end

  test "an edit and a delete made while disconnected show after reconnecting" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "[data-message-id='#{@messages[0].id}']", text: "First words"
    assert_selector "[data-message-id='#{@messages[1].id}']", text: "Second words"
    # Subscribed, so there is a connection to drop
    assert_selector "body"
    Timeout.timeout(5) { sleep 0.05 until ActionCable.server.connections.any? }

    while_disconnected do
      MessageEditService.update(message: @messages[0], params: { content: "<div>First words, revised</div>" },
        user: @author, organization: @organization)
      MessageDeletionService.delete(message: @messages[1], user: @author, organization: @organization)
      @missed = MessageCreationService.create(params: { content: "<div>Posted meanwhile</div>" },
        user: @author, channel: @channel, organization: @organization)
    end
    drop_cable_connections

    # The catch-up from before (PCORE-450) adds new messages
    assert_selector "[data-message-id='#{@missed.id}']", text: "Posted meanwhile", wait: 15

    assert_selector "[data-message-id='#{@messages[0].id}']", text: "First words, revised", wait: 15
    within("[data-message-id='#{@messages[0].id}']") { assert_text "(edited)" }
    assert_selector "[data-message-id='#{@messages[1].id}']", text: "This message was deleted"
    assert_no_text "Second words"
    assert_selector "[data-message-id='#{@messages[2].id}']", text: "Third words"
  end
end
