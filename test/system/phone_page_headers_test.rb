require "application_system_test_case"

# PCORE-796: on a 390px phone the Activity, People and Files headers had
# 24px padding round the 44px back-button row, a 92px band with empty space
# above the title. They now take the channel header's phone padding, so the
# title row sits 6px from the top and Activity's header is as tall as a
# channel's. Desktop keeps its 24px.
class PhonePageHeadersTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  HEADER = "[data-page-header]".freeze

  def setup
    @created_objects = []
    @user = create_user("phone-headers@example.com", "Hal Header")
    @organization = create_organization("Phone Headers Org")
    @channel = create_channel("design")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a 390px phone the Activity, People and Files headers are compact" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)

    visit organization_organization_channel_path(@organization, @channel)
    channel_header = find("button[data-channel-details]", text: "design")
      .ancestor("div.border-b", match: :first)
    channel_height = evaluate_script("arguments[0].getBoundingClientRect().height", channel_header)

    {
      "Activity" => organization_organization_activity_path(@organization),
      "People" => organization_organization_people_path(@organization),
      "Files" => organization_files_path(@organization)
    }.each do |title, path|
      visit path
      header = find(HEADER, text: title)
      header.assert_selector "button[aria-label='Back to channels']", visible: true
      gap = evaluate_script(<<~JS, header)
        arguments[0].firstElementChild.getBoundingClientRect().top - arguments[0].getBoundingClientRect().top
      JS
      assert_in_delta 6, gap, 0.5, "#{title}: space above the title row"
      next unless title == "Activity"

      height = evaluate_script("arguments[0].getBoundingClientRect().height", header)
      assert_operator height, :<=, 57, "Activity header height"
      assert_in_delta channel_height, height, 1, "Activity header matches the channel header"
    end
  end

  test "on desktop the headers keep their 24px padding" do
    visit organization_files_path(@organization)
    header = find(HEADER, text: "Files")
    assert_equal "24px", evaluate_script("getComputedStyle(arguments[0]).paddingTop", header)
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
