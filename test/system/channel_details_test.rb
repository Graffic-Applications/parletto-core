require "application_system_test_case"

# The channel details (PCORE-725): the channel's name in the header opens
# About, Members, Pinned and Files tabs. On a phone the header has only the
# name and Search, and the details fill the screen.
class ChannelDetailsSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("channel-details@example.com", "Details Owner")
    @other = create_user("channel-details-other@example.com", "Details Teammate")
    @organization = create_organization("Channel Details Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("details-room")
    @channel.update!(description: "Where the details live")
    [ @user, @other ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: @channel) }
    blob = ActiveStorage::Blob.create_and_upload!(io: file_fixture("avatar.png").open, filename: "floor-plan.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: @other, channel: @channel,
      content: %(<div>The plan<action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment></div>))
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a 390px phone the name opens the details full screen: About, Files with the upload, Members" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The plan"
    assert_selector "main", style: { transform: "none" }

    # The header: the name and Search; the rest is in the details
    assert_selector "main button[aria-label='Search']"
    assert_no_selector "button[aria-label='Channel actions']"
    assert_no_selector "[data-testid='channel-star']"
    assert_no_selector "button[aria-label^='Pinned messages']"
    assert_no_selector "[data-testid='channel-topic']"

    find("button[data-channel-details]", text: "details-room").click

    within("[role='dialog']") do
      assert_selector "[role='tab'][aria-selected='true']", text: "About"
      assert_text "Where the details live"
      assert_text "By Details Owner on"
      assert_text "2 members"
      assert_selector "[role='radio']", count: 3
      assert_button "Leave channel"
    end
    # It fills the screen
    assert_equal [ WIDTH, 844 ], page.evaluate_script(<<~JS)
      (() => { const r = document.querySelector("[role='dialog']").getBoundingClientRect();
               return [Math.round(r.width), Math.round(r.height)]; })()
    JS

    within("[role='dialog']") do
      find("[role='tab']", text: "Files").click
      within("[role='tabpanel']") do
        assert_link "floor-plan.png"
        assert_text "Details Teammate"
      end

      find("[role='tab']", text: "Members").click
      within("ul[aria-label='Channel members']") do
        assert_text "Details Owner (you)"
        assert_text "Details Teammate"
      end
    end

    find("[role='dialog'] > button", text: "Close").click
    assert_no_selector "[role='dialog']"
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  test "on a computer the name opens the details as a panel, Escape closes it, and the header keeps its buttons" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The plan"
    assert_selector "main", style: { transform: "none" }
    assert_selector "button[aria-label='Channel actions']"
    assert_selector "[data-testid='channel-topic']", text: "Where the details live"
    # Star and Pinned are in the three-dot menu, not icons on the header (PCORE-733)
    assert_no_selector "[data-testid='channel-star']"
    assert_no_selector "button[aria-label^='Pinned messages']"
    find("button[aria-label='Channel actions']").click
    assert_selector "[data-testid='channel-star']", exact_text: "Star channel"
    assert_selector "button[aria-label='Pinned messages (0)']"
    find("button[aria-label='Channel actions']").click

    find("button[data-channel-details]").click
    within("[role='dialog']") do
      assert_text "Where the details live"
      find("[role='tab']", text: "Pinned").click
      assert_text "Nothing is pinned yet"
    end
    width = page.evaluate_script("document.querySelector(\"[role='dialog']\").getBoundingClientRect().width")
    assert_operator width, :<=, 512

    find("body").send_keys(:escape)
    assert_no_selector "[role='dialog']"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
