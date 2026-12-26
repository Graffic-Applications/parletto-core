require "application_system_test_case"

# PCORE-802 phone dialog audit. On a phone the user group and Add People
# dialogs fill the screen with Close in the header, scroll their body and
# keep the footer buttons on screen when the keyboard takes half of it.
# The create-channel card stacks, with 44px taps. A 420px-tall viewport
# stands in for the keyboard: the app shrinks to what it leaves.
class PhoneDialogsTest < ApplicationSystemTestCase
  KEYBOARD_UP_HEIGHT = 420

  def setup
    @created_objects = []
    @user = create_user("phone-dialogs-owner@example.com", "Pat Owner")
    @bea = create_user("phone-dialogs-bea@example.com", "Bea Member")
    @organization = create_organization("Phone Dialogs Org")
    OrganizationMembership.create!(user: @bea, organization: @organization, role: "member")
    @channel = create_channel("phone-room")
    [ @user, @bea ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
  end

  # The emulation outlives the test in the shared browser
  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "with the keyboard up the user group dialog fills the screen and Save stays on it" do
    phone(360, KEYBOARD_UP_HEIGHT)
    log_in_as(@user)
    visit organization_organization_settings_groups_path(@organization)
    click_button "New group"

    dialog = find("[role='dialog']")
    assert_equal({ "left" => 0, "top" => 0, "width" => 360, "height" => KEYBOARD_UP_HEIGHT },
      rect(dialog).slice("left", "top", "width", "height").transform_values(&:round))
    within(dialog) do
      assert_on_screen find("h2", text: "New group")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Save group")
      assert_tappable_on_screen find_button("Cancel")
      assert_operator rect(find("label", text: "Bea Member"))["height"], :>=, 44

      fill_in "Handle", with: "crew"
      fill_in "Display name", with: "Crew"
      # Below the fold before: the body scrolls to it
      find("label", text: "Bea Member").click
      click_button "Save group"
    end
    assert_no_selector "[role='dialog']"
    within("ul[aria-label='User groups']") { assert_text "@crew" }
  end

  test "at 390px Add People fills the screen, its taps are 44px and it adds the person" do
    phone(390, 844)
    log_in_as(@user)
    visit organization_organization_new_channel_path(@organization)
    find("input[aria-label^='Search channels']").fill_in(with: "phone-new")
    within("main") { click_button "Create", exact_text: true }

    dialog = find("[role='dialog']", text: "Add People to Channel")
    within(dialog) do
      find("input[placeholder='Type a name…']").fill_in(with: "Bea")
      find("button", text: "Bea Member").click
      assert_tappable_on_screen find("button[aria-label='Remove Bea Member']")
    end

    # The keyboard comes up: the footer moves above it
    phone(390, KEYBOARD_UP_HEIGHT)
    assert_equal [ 390, KEYBOARD_UP_HEIGHT ], rect(dialog).values_at("width", "height").map(&:round)
    within(dialog) do
      assert_tappable_on_screen find_button("Skip")
      assert_tappable_on_screen find_button("Add People")
      click_button "Add People"
    end
    assert_no_selector "[role='dialog']"
    assert_current_path(%r{/channels/\d+\z})
    assert ChannelMembership.exists?(user: @bea, channel: Channel.find_by!(name: "phone-new"))
  end

  test "at 360px the create-channel card stacks and a missed checkbox tap doesn't create the channel" do
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_new_channel_path(@organization)
    find("input[aria-label^='Search channels']").fill_in(with: "phone-private")

    private_label = find("label", text: "Make this channel private")
    description = find_field("Description (optional)")
    create = within("main") { find_button("Create", exact_text: true) }
    [ private_label, description, create ].each { |el| assert_tappable_on_screen(el) }
    assert_operator rect(create)["top"], :>=, rect(description)["bottom"], "Create sits under the fields"

    # The far end of the row toggles Private rather than creating the channel
    label = rect(private_label)
    page.driver.browser.action
      .move_to_location(label["right"].to_i - 10, (label["top"] + label["height"] / 2).to_i).click.perform
    assert_checked_field "Make this channel private"
    assert_no_selector "[role='dialog']"
    assert_nil Channel.find_by(name: "phone-private")
  end

  test "on a phone the channel details Members tab has 44px Add people and Find members" do
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("button", text: "phone-room", match: :first).click
    within("[role='dialog']") do
      click_on "Members", match: :first
      assert_tappable_on_screen find_button("Add people")
      assert_operator rect(find_field("Find members"))["height"], :>=, 44
    end
  end

  test "on a computer the user group dialog stays a centered dialog" do
    log_in_as(@user)
    visit organization_organization_settings_groups_path(@organization)
    click_button "New group"

    box = rect(find("[role='dialog']"))
    viewport = page.evaluate_script("[innerWidth, innerHeight]")
    assert_operator box["left"], :>, 0
    assert_operator box["top"], :>, 0
    assert_operator box["width"], :<=, 512
    assert_operator box["bottom"], :<, viewport[1]
    assert_operator rect(find_button("Save group"))["height"], :<, 44
  end

  private

  def phone(width, height)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: height, deviceScaleFactor: 2, mobile: true)
  end

  def rect(element)
    page.evaluate_script("arguments[0].getBoundingClientRect().toJSON()", element)
  end

  def assert_on_screen(element)
    box = rect(element)
    width, height = page.evaluate_script("[innerWidth, innerHeight]")
    assert box["top"] >= 0 && box["bottom"] <= height && box["left"] >= 0 && box["right"] <= width,
      "#{element.text.inspect} off screen: #{box.inspect} in #{width}x#{height}"
  end

  def assert_tappable_on_screen(element)
    assert_on_screen(element)
    box = rect(element)
    assert_operator box["height"], :>=, 44, "#{element.text.inspect} is #{box["height"]}px tall"
    assert_operator box["width"], :>=, 44, "#{element.text.inspect} is #{box["width"]}px wide"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
