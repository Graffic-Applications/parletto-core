require "application_system_test_case"

# PCORE-822. On a phone the channel header's second line is the topic, or
# "Set a topic", and tapping it opens the topic dialog full screen with the
# keyboard up, as the header's topic does on a computer. The header keeps its
# one 56px row at 360px: the name's and the topic's tap areas split it.
# Someone who can't edit the topic (the same rule as a computer's) still sees
# it under the name, read-only.
class ChannelTopicPhoneTest < ApplicationSystemTestCase
  KEYBOARD_UP_HEIGHT = 420

  def setup
    @created_objects = []
    @olive = @user = create_user("topic-phone-olive@example.com", "Olive Owner")
    @bruno = create_user("topic-phone-bruno@example.com", "Bruno Member")
    @organization = create_organization("Topic Phone Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "release-planning", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
  end

  # The emulation outlives the test in the shared browser
  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "on a phone a member sets the topic from the header and another session sees it live" do
    using_session(:olive) do
      log_in_as(@olive)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "release-planning"
    end

    phone(360, 800)
    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    header = find("[data-channel-details]").ancestor("div.border-b")
    topic = find("button[data-testid=channel-topic]", text: "Set a topic")
    # One row, as before: back, the name over the topic, Search (56px and
    # the border)
    assert_equal 57, rect(header)["height"].round
    assert_on_screen find_button("Search")
    assert_operator rect(topic)["top"], :>=, rect(find("[data-channel-details]"))["bottom"] - 1
    # The tap areas split the header: the top half is the name's, the bottom
    # half the topic's, across both lines
    box = rect(header)
    x = rect(topic)["left"] + 40
    assert_equal "name", hit(x, box["top"] + 3)
    assert_equal "name", hit(x, box["top"] + 26)
    assert_equal "topic", hit(x, box["top"] + 34)
    assert_equal "topic", hit(x, box["bottom"] - 3)

    topic.click
    dialog = find("[role='dialog']", text: "Set a topic")
    within(dialog) { assert_equal "channel-topic", page.evaluate_script("document.activeElement.id") }

    # The keyboard comes up: the field and Save stay on screen
    phone(360, KEYBOARD_UP_HEIGHT)
    assert_equal({ "left" => 0, "top" => 0, "width" => 360, "height" => KEYBOARD_UP_HEIGHT },
      rect(dialog).slice("left", "top", "width", "height").transform_values(&:round))
    within(dialog) do
      assert_on_screen find_field("Topic")
      assert_tappable_on_screen find_button("Save")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Close")
      fill_in "Topic", with: "Shipping the next release"
      click_button "Save"
    end

    assert_no_selector "[role='dialog']"
    assert_selector "button[data-testid=channel-topic]", text: "Shipping the next release"
    assert_equal "Shipping the next release", @channel.reload.description

    using_session(:olive) do
      assert_selector "[data-testid=channel-topic]", text: "Shipping the next release"
    end
  end

  # The same rule as a computer's header: can_edit_description
  test "on a phone a non-member previewing the channel sees the topic read-only under the name" do
    other = Channel.create!(name: "old-plans", kind: :public_channel, organization: @organization,
      created_by: @olive, description: "Old plans")
    ChannelMembership.create!(user: @olive, channel: other)
    phone(360, 800)
    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, other)
    assert_selector "main", style: { transform: "none" }

    assert_selector "[data-channel-details] [data-testid=channel-header-subtitle]", text: "Old plans"
    assert_no_selector "button[data-testid=channel-topic]"
    assert_no_text "Set a topic"
  end

  private

  def phone(width, height)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: height, deviceScaleFactor: 2, mobile: true)
  end

  # Which header button a tap at (x, y) lands on
  def hit(x, y)
    page.evaluate_script(<<~JS, x, y)
      ((x, y) => {
        const el = document.elementFromPoint(x, y);
        if (el?.closest("[data-channel-details]")) return "name";
        if (el?.closest("button[data-testid=channel-topic]")) return "topic";
        return el && el.outerHTML.slice(0, 80);
      })(arguments[0], arguments[1])
    JS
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
