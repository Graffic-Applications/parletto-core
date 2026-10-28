require "application_system_test_case"

# PCORE-222: "Forward" in a message's menu posts it to a DM with a comment.
# The DM shows the comment and a card of the original that opens it, and a
# DM member who can't read the original's private channel only sees
# "Original message unavailable".
class ForwardMessageSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("forward-sys-me@example.com", "Forward Me")
    @organization = create_organization("Forward Sys Org")
    @teammate = create_user("forward-sys-teammate@example.com", "Forward Teammate")
    @outsider = create_user("forward-sys-outsider@example.com", "Olive Outsider")
    [ @teammate, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @private_channel = Channel.create!(name: "forward-sys-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @teammate, channel: @private_channel)
    @original = Message.create!(user: @teammate, channel: @private_channel,
      content: "<div>Quarterly numbers are in</div>")
    @dm = Channel.find_or_create_dm([ @user.id, @outsider.id ], @organization)
  end

  test "forwards a message to a DM with a comment, and the card opens the original" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @private_channel)
    assert_selector "main", style: { transform: "none" }

    message = find("#messages [data-message-id='#{@original.id}']")
    message.hover
    within(message) { find("button[aria-label='Forward']").click }

    within("[role='dialog']") do
      assert_text "Forward message"
      fill_in "Search channels and direct messages", with: "Olive"
      click_on "Olive Outsider"
      fill_in "Add a comment (optional)", with: "Take a look"
      click_on "Forward to Olive Outsider"
    end
    assert_text "Message forwarded to Olive Outsider"

    forward = Message.find_by!(channel: @dm)
    assert_equal @original, forward.forwarded_message

    visit organization_organization_channel_path(@organization, @dm)
    assert_selector "main", style: { transform: "none" }
    within("#messages [data-message-id='#{forward.id}']") do
      assert_text "Take a look"
      card = find("a[data-testid='forwarded-message']")
      assert_includes card.text, "Forwarded from #forward-sys-private"
      assert_includes card.text, "Forward Teammate"
      assert_includes card.text, "Quarterly numbers are in"
      card.click
    end

    assert_current_path(/channels\/#{@private_channel.id}\?message=#{@original.id}/)
    assert_selector "#messages [data-message-id='#{@original.id}'][data-link-highlight='true']"
  end

  test "a DM member who can't read the original sees that it is unavailable" do
    MessageCreationService.create(params: { content: "<div>Take a look</div>", forwarded_message: @original },
      user: @user, channel: @dm, organization: @organization)

    log_in_as(@outsider)
    visit organization_organization_channel_path(@organization, @dm)
    assert_selector "main", style: { transform: "none" }

    within("#messages") do
      assert_text "Take a look"
      assert_selector "[data-testid='forwarded-message']", text: "Original message unavailable"
      assert_no_text "Quarterly numbers"
      assert_no_text "forward-sys-private"
    end
  end
end
