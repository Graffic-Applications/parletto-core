require "application_system_test_case"

# Messages from the same person a few minutes apart share one avatar and
# name, as in Slack (PCORE-606): the later ones show only their text, with
# the time in the gutter on hover. A message that arrives live joins the
# group above it.
class MessageGroupingTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("grouping-me@example.com", "Grouping Me")
    @other = create_user("grouping-other@example.com", "Grouping Other")
    @organization = create_organization("Grouping Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("grouping-room")
    [ @user, @other ].each { |user| user.ensure_membership_in(@channel) }

    # Grouping breaks at the browser's local midnight. Every real timezone's
    # midnight falls on a UTC quarter hour, so minutes :10 to :12 UTC are on
    # one local day wherever the browser runs, at any time of day.
    @base = (1.hour.ago).utc.change(min: 10)
    @earlier = Message.create!(user: @other, channel: @channel, content: "<div>An hour ago</div>", created_at: @base - 1.hour)
    @first = Message.create!(user: @other, channel: @channel, content: "<div>First thought</div>", created_at: @base)
    @second = Message.create!(user: @other, channel: @channel, content: "<div>Second thought</div>", created_at: @base + 1.minute)
    @user.channel_memberships.find_by!(channel: @channel).update!(last_read_at: Time.current)

    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
  end

  def message_element(message)
    find("#messages [data-message-id='#{message.id}']")
  end

  test "later messages within five minutes show without avatar or name, the time on hover" do
    # More than five minutes before: a group of its own
    within(message_element(@earlier)) { assert_selector "strong", text: "Grouping Other" }
    within(message_element(@first)) { assert_selector "strong", text: "Grouping Other" }

    second = message_element(@second)
    within(second) do
      assert_text "Second thought"
      assert_no_selector "strong"
      assert_no_selector "img"
      # Opacity 0 counts as not visible to Selenium
      assert_selector "[data-gutter-time]", visible: :all, style: { opacity: "0" }
    end

    second.hover
    within(second) do
      assert_selector "[data-gutter-time]", style: { opacity: "1" }
      # The hover bar still works on a grouped message
      find("button[aria-label='React with 👍']").click
    end
    within(message_element(@second)) { assert_selector "button[title='Grouping Me']", text: "👍" }
  end

  test "a message that arrives live joins the group above it" do
    live = travel_to(@base + 2.minutes) do
      MessageCreationService.create(params: { content: "<div>Third thought</div>" },
        user: @other, channel: @channel, organization: @organization)
    end

    within("#messages [data-message-id='#{live.id}']") do
      assert_text "Third thought"
      assert_no_selector "strong"
      assert_selector "[data-gutter-time]", visible: :all
    end
  end
end
