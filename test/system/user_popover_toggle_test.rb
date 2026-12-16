require "application_system_test_case"

# Clicking a message avatar opens the profile popover and clicking it
# again closes it (PCORE-637). A click elsewhere and Escape still close it.
class UserPopoverToggleTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @olive = @user = create_user("toggle-olive@example.com", "Olive Owner")
    @bruno = create_user("toggle-bruno@example.com", "Bruno Member")
    @organization = create_organization("Toggle Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "toggle-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @bruno, channel: @channel, content: "<div>Hello from Bruno</div>")
  end

  test "the avatar toggles the popover; a click elsewhere and Escape close it" do
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Bruno"
    avatar = find("div.w-9.h-9.cursor-pointer", text: "B")

    avatar.click
    assert_text "Send direct message"
    # Pinned: moving away leaves it open
    find("div", exact_text: "Hello from Bruno", match: :first).hover
    sleep 0.3
    assert_text "Send direct message"

    avatar.click
    assert_no_text "Send direct message"

    avatar.click
    assert_text "Send direct message"
    find("div", exact_text: "Hello from Bruno", match: :first).click
    assert_no_text "Send direct message"

    avatar.click
    assert_text "Send direct message"
    find("body").send_keys(:escape)
    assert_no_text "Send direct message"
  end
end
