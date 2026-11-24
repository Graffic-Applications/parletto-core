require "application_system_test_case"

# An empty channel opens on its start, like Slack (PCORE-529): who created
# it and when, with Add people and Add description buttons that open the
# header's dialogs. General explains what it is for instead.
class ChannelIntroTest < ApplicationSystemTestCase
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("intro-ada@example.com", "Ada Owner")
    @organization = create_organization("Intro Org")
    @channel = create_channel("marketing")
    @channel.update_column(:created_at, Time.zone.local(2026, 11, 12, 10))
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  # The phone test's emulation outlives it in the shared browser
  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def intro
    find("[data-testid=channel-intro]")
  end

  def visit_channel(channel)
    visit organization_organization_channel_path(@organization, channel)
    # The desktop channel pane slides in on load; click once it is at rest
    assert_selector "main", style: { transform: "none" }
  end

  test "an empty channel shows the intro, and its buttons open Add people and the topic dialog" do
    visit_channel(@channel)

    within(intro) do
      assert_text "This is the very beginning of the #marketing channel"
      assert_text "Created by Ada Owner on 12 November 2026"
      click_button "Add people"
    end
    within("[role=dialog]") { assert_text "Add People to Channel" }
    find("body").send_keys(:escape)
    assert_no_selector "[role=dialog]"

    within(intro) { click_button "Add description" }
    within("[role=dialog]") do
      fill_in "Topic", with: "Campaigns and launches"
      click_button "Save"
    end
    assert_no_selector "[role=dialog]"
    within(intro) do
      assert_text "Campaigns and launches"
      assert_button "Edit description"
    end
    assert_no_text "No messages yet"
  end

  test "at iPhone width the intro's buttons stack inside the screen and Add people opens" do
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    visit_channel(@channel)

    add_people = intro.find_button("Add people")
    add_description = intro.find_button("Add description")
    rect = ->(el) { page.evaluate_script("arguments[0].getBoundingClientRect().toJSON()", el) }
    assert_operator rect.(add_description)["top"], :>=, rect.(add_people)["bottom"], "the buttons stack"
    assert_operator rect.(add_description)["right"], :<=, IPHONE_WIDTH
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, IPHONE_WIDTH

    add_people.click
    within("[role=dialog]") { assert_text "Add People to Channel" }
  end

  test "General says it includes everyone and has no Add people" do
    general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: general)
    visit_channel(general)

    within(intro) do
      assert_text "This is the very beginning of the #General channel"
      assert_text "This is the one channel that will always include everyone."
      assert_no_button "Add people"
      assert_button "Add description"
    end
  end

  test "the intro stays above the first message once the channel has messages" do
    MessageCreationService.create(params: { content: "<div>First post</div>" },
      user: @user, channel: @channel, organization: @organization)
    visit_channel(@channel)

    assert_selector "[data-message-id]", text: "First post"
    assert_selector "[data-testid=channel-intro] + div [data-message-id]", text: "First post"
  end
end
