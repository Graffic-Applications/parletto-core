require "application_system_test_case"

# PCORE-203: a member sets a channel's topic from the header. It shows next to
# the name, is still there after a reload, and reaches other members live.
class ChannelTopicTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("topic-olive@example.com", "Olive Owner")
    @bruno = create_user("topic-bruno@example.com", "Bruno Member")
    @organization = create_organization("Topic Org")
    @created_objects << OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = create_channel("release-planning")
    [ @user, @bruno ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
  end

  test "a member sets a topic from the header and sees it after a reload" do
    using_session(:olive) do
      log_in_as(@user)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "release-planning"
    end

    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in on load; click once it is at rest
    assert_selector "main", style: { transform: "none" }
    click_button "Set a topic"
    within("[role=dialog]") do
      fill_in "Topic", with: "  Shipping the next release  "
      click_button "Save"
    end

    assert_no_selector "[role=dialog]"
    assert_selector "[data-testid=channel-topic][title='Shipping the next release']", text: "Shipping the next release"
    assert_equal "Shipping the next release", @channel.reload.description

    visit current_path
    assert_selector "[data-testid=channel-topic]", text: "Shipping the next release"
    assert_no_text "Set a topic"

    using_session(:olive) do
      assert_selector "[data-testid=channel-topic]", text: "Shipping the next release"
    end
  end
end
