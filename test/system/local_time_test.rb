require "application_system_test_case"

# PCORE-240: the browser's time zone is saved silently on first load, it can
# be changed in Settings → About Me, and others see the member's local time in
# the user popover. The browser's zone is pinned over CDP, never the host's,
# and both zones have no daylight saving time, so the difference is fixed.
class LocalTimeTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @olive = @user = create_user("tz-olive@example.com", "Olive Tokyo")
    @bruno = create_user("tz-bruno@example.com", "Bruno Sao Paulo")
    @organization = create_organization("Time Zone Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "tz-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @olive.update!(time_zone: "Asia/Tokyo")
    Message.create!(user: @olive, channel: @channel, content: "<div>Good morning from Tokyo</div>")
  end

  test "the browser's zone is saved, others see the local time, and settings change it" do
    page.driver.browser.execute_cdp("Emulation.setTimezoneOverride", timezoneId: "America/Sao_Paulo")
    assert_nil @bruno.time_zone

    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Good morning from Tokyo"
    wait_until { @bruno.reload.time_zone == "America/Sao_Paulo" }

    # Tokyo is UTC+9 and São Paulo UTC-3 all year
    find("div.w-9.h-9.cursor-pointer", text: "O").hover
    assert_selector "[data-testid='user-popover-local-time']",
      text: /\A\d{1,2}:\d{2} [AP]M local time \(12 h ahead\)\z/

    visit user_settings_about_path
    assert_text "Teammates see your local time when they hover over your name."
    assert_equal "America/Sao_Paulo", find("#user_time_zone").value
    select "Asia/Tokyo", from: "Time zone"
    click_button "Save Changes"
    assert_text "Profile updated successfully"
    assert_equal "Asia/Tokyo", @bruno.reload.time_zone

    # Same clock now, so no difference is shown
    visit organization_organization_channel_path(@organization, @channel)
    find("div.w-9.h-9.cursor-pointer", text: "O").hover
    assert_selector "[data-testid='user-popover-local-time']", text: /\A\d{1,2}:\d{2} [AP]M local time\z/
  ensure
    page.driver.browser.execute_cdp("Emulation.setTimezoneOverride", timezoneId: "")
  end

  private

  def wait_until(timeout: Capybara.default_max_wait_time)
    deadline = Time.current + timeout
    until yield
      flunk "condition not met within #{timeout}s" if Time.current > deadline
      sleep 0.05
    end
  end
end
