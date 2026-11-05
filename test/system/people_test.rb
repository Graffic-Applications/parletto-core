require "application_system_test_case"

# PCORE-255: a member opens People from the sidebar, searches for a colleague
# they share no channel with, opens their popover and messages them; the DM
# is created. On a 390px phone the page fits the screen.
class PeopleSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390

  def setup
    @created_objects = []
    @owner = @user = create_user("people-system-owner@example.com", "Pat Owner")
    @organization = create_organization("People Org")
    @member = create_user("people-system-member@example.com", "Mo Member")
    @colleague = create_user("people-system-colleague@example.com", "Dana Designer")
    @colleague.update!(title: "Product designer", pronouns: "they/them", time_zone: "Asia/Tokyo")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    log_in_as(@member)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  def people_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_people_path(@organization)}']")
  end

  def row(user)
    find("[data-person-row='#{user.id}']")
  end

  test "a member searches, finds a colleague and opens a DM" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    people_link.click
    assert_current_path organization_organization_people_path(@organization)
    assert_selector "[data-person-row]", count: 3
    assert_no_text "@example.com"

    fill_in "Search people by name or title", with: "designer"
    assert_selector "[data-person-row]", count: 1
    within(row(@colleague)) do
      assert_text "Dana Designer"
      assert_text "they/them"
      assert_text "Product designer"
      assert_text(/\d{1,2}:\d{2} (AM|PM) local time/)
    end

    row(@colleague).find("button", text: "Dana Designer").click
    assert_selector "[role='dialog'][aria-label='Dana Designer']", text: "Send direct message"
    find("body").send_keys(:escape)
    assert_no_selector "[role='dialog'][aria-label='Dana Designer']"

    find("button[aria-label='Message Dana Designer']").click
    assert_current_path %r{/organizations/#{@organization.id}/channels/\d+\z}
    dm = @organization.channels.direct_messages.with_exact_members([ @member.id, @colleague.id ]).first
    assert dm, "the DM was created"
    assert_current_path organization_organization_channel_path(@organization, dm)

    # Message again opens the same DM
    people_link.click
    fill_in "Search people by name or title", with: "dana"
    find("button[aria-label='Message Dana Designer']").click
    assert_current_path organization_organization_channel_path(@organization, dm)
    assert_equal [ dm ], @organization.channels.direct_messages.with_exact_members([ @member.id, @colleague.id ]).to_a
  end

  # PCORE-349
  test "an active bot is listed with the BOT badge and can be messaged" do
    bot = Bot.build_for(organization: @organization, created_by: @owner, name: "Ledger bot")
    bot.save!
    revoked = Bot.build_for(organization: @organization, created_by: @owner, name: "Ledger old bot")
    revoked.save!
    revoked.revoke!
    channel = create_channel("people-bots")
    [ @member, bot.user ].each { |user| user.ensure_membership_in(channel) }

    visit organization_organization_people_path(@organization)
    assert_selector "[data-person-row]", count: 4
    fill_in "Search people by name or title", with: "ledger"
    assert_selector "[data-person-row]", count: 1
    within(row(bot.user)) do
      assert_selector "[data-testid='bot-badge']", text: "BOT"
      assert_no_text "local time"
    end
    assert_no_text "Ledger old bot"

    assert_selector "main", style: { transform: "none" }
    row(bot.user).find("button", text: "Ledger bot").click
    assert_selector "[role='dialog'][aria-label='Ledger bot'] [data-testid='bot-badge']"
    find("body").send_keys(:escape)

    find("button[aria-label='Message Ledger bot']").click
    assert_current_path %r{/organizations/#{@organization.id}/channels/\d+\z}
    dm = @organization.channels.direct_messages.with_exact_members([ @member.id, bot.user_id ]).first
    assert dm, "the DM with the bot was created"
    assert_current_path organization_organization_channel_path(@organization, dm)
  end

  test "the page fits a 390px phone" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    click_link "People"
    assert_current_path organization_organization_people_path(@organization)
    assert_selector "[data-person-row='#{@colleague.id}']", text: "Product designer"
    # Measure once the page has slid in
    assert_selector "main", style: { transform: "none" }

    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
    message = row(@colleague).find("button[aria-label='Message Dana Designer']")
    rect = message.evaluate_script("this.getBoundingClientRect().toJSON()")
    assert_operator rect["right"], :<=, WIDTH
    assert_operator rect["height"], :>=, 44

    row(@colleague).find("button", text: "Dana Designer").click
    popover = find("[role='dialog'][aria-label='Dana Designer']")
    box = popover.evaluate_script("this.getBoundingClientRect().toJSON()")
    assert_operator box["left"], :>=, 0
    assert_operator box["right"], :<=, WIDTH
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
