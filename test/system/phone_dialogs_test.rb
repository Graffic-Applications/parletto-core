require "application_system_test_case"

# PCORE-802 phone dialog audit. On a phone the user group and Add People
# dialogs fill the screen with Close in the header, scroll their body and
# keep the footer buttons on screen when the keyboard takes half of it.
# The create-channel card stacks, with 44px taps. A 420px-tall viewport
# stands in for the keyboard: the app shrinks to what it leaves.
# PCORE-805 did the same for Forward message, Create a poll and Members,
# PCORE-811 for Bookmark, Send feedback and Report, checked at 360x360: a
# 667px phone with the keyboard up. PCORE-813: Edit history, the sidebar's
# section dialogs and the Scheduled tab's Edit.
class PhoneDialogsTest < ApplicationSystemTestCase
  KEYBOARD_UP_HEIGHT = 420
  SHORT_PHONE_KEYBOARD_UP_HEIGHT = 360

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

  # PCORE-805: at 360x420 Forward message was 479px tall, its title and
  # Close above the top of the screen
  test "with the keyboard up Forward message fills the screen and forwards" do
    message = Message.create!(user: @bea, channel: @channel, content: "<div>Worth passing on</div>")
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Worth passing on"

    sheet_action(message, "Forward")

    dialog = find("[role='dialog']", text: "Forward message")
    phone(360, KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360)
    within(dialog) do
      assert_on_screen find("h2", text: "Forward message")
      assert_tappable_on_screen find_button("Close")
      fill_in "Search channels and direct messages", with: "phone"
      destination = find("ul[aria-label='Forward to'] button", text: "phone-room")
      assert_operator rect(destination)["height"], :>=, 44
      destination.click
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Forward to #phone-room")
      click_button "Forward to #phone-room"
    end
    assert_no_selector "[role='dialog']"
    assert_text "Message forwarded to #phone-room"
  end

  # Before, Post poll sat under the fold and the title scrolled away
  test "with the keyboard up Create a poll fills the screen and Post poll stays on it" do
    phone(360, KEYBOARD_UP_HEIGHT)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "trix-toolbar"
    find("button[aria-label='Create poll']:not(:disabled)").click

    dialog = find("[role='dialog']", text: "Create a poll")
    assert_fills_screen(dialog, 360)
    within(dialog) do
      fill_in "Question", with: "Lunch?"
      fill_in "Option 1", with: "Pizza"
      fill_in "Option 2", with: "Sushi"
      2.times { click_button "Add option" }
      fill_in "Option 4", with: "Tacos"
      assert_tappable_on_screen find("button[aria-label='Remove option 4']")

      assert_on_screen find("h2", text: "Create a poll")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Post poll")
      click_button "Post poll"
    end
    assert_no_selector "[role='dialog']"
    assert_selector "[data-testid='poll-card']", text: "Lunch?"
  end

  # The Members dialog that opens after Add People: 550px tall with
  # eleven members, its title and Close above the top of the screen
  test "with the keyboard up the Members dialog fills the screen and its list scrolls" do
    8.times do |n|
      ChannelMembership.create!(user: org_member("phone-dialogs-m#{n}@example.com", "Member #{n}"), channel: @channel)
    end
    org_member("phone-dialogs-cal@example.com", "Cal Newcomer")
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("button", text: "phone-room", match: :first).click
    within("[data-testid='channel-details']") do
      click_on "Members", match: :first
      click_button "Add people"
    end
    within(find("[role='dialog']", text: "Add People to Channel")) do
      find("input[placeholder='Type a name…']").fill_in(with: "Cal")
      find("button", text: "Cal Newcomer").click
      click_button "Add People"
    end

    dialog = find("[role='dialog']", text: "11 members")
    phone(360, KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360)
    within(dialog) do
      assert_on_screen find("h2", text: "Members")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Add people")
      list = find("ul[aria-label='Channel members']")
      assert_operator page.evaluate_script("arguments[0].scrollHeight - arguments[0].clientHeight", list), :>, 0
      last = find("li", text: "Member 7")
      page.execute_script("arguments[0].scrollIntoView({ block: 'end' })", last)
      assert_on_screen last
    end
  end

  # PCORE-811: 386px tall at 360x420, 418 with the link error
  test "on a short phone with the keyboard up Add a bookmark fills the screen, error and all" do
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("button", text: "phone-room", match: :first).click
    within("[data-testid='channel-details']") { click_button "Add bookmark" }

    dialog = find("[role='dialog']", text: "Add a bookmark")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      fill_in "Link", with: "javascript:alert(1)"
      fill_in "Name", with: "Runbook"
      click_button "Add"
      assert_text "Enter a link that starts with http:// or https://"

      assert_on_screen find("h2", text: "Add a bookmark")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Add")
      fill_in "Link", with: "docs.example.com/runbook"
      click_button "Add"
    end
    assert_no_selector "[role='dialog']", text: "Add a bookmark"
    assert_equal "https://docs.example.com/runbook", ChannelBookmark.find_by!(channel: @channel).url
  end

  # PCORE-811: 415px tall at 360x420
  test "on a short phone with the keyboard up Send feedback fills the screen and sends" do
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    log_in_as(@user)
    visit user_settings_path
    click_button "Send feedback"

    dialog = find("[role='dialog']", text: "Send feedback")
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      fill_in "Feedback", with: "The bookmark dialog was cut off"
      assert_on_screen find("h2", text: "Send feedback")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Send")
      click_button "Send"
    end
    assert_text "Thanks, your feedback is in."
    assert_no_selector "[role='dialog']", text: "Send feedback"
  end

  # PCORE-811: 391px tall at 360x420
  test "on a short phone with the keyboard up Report message fills the screen and reports" do
    message = Message.create!(user: @bea, channel: @channel, content: "<div>Something nasty</div>")
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Something nasty"
    sheet_action(message, "Report message")

    # Not the sheet, which also says Report message as it slides away
    dialog = find("[role='dialog']", text: "Reason (optional)")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      fill_in "Reason (optional)", with: "Spam"
      assert_on_screen find("h2", text: "Report message")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Report")
      click_button "Report"
    end
    assert_text "Thanks. The organization's admins will review it."
    assert_equal "Spam", ContentReport.find_by!(message: message).reason
  end

  # PCORE-813: six versions ran 400px past the bottom of the dialog and
  # couldn't be scrolled to
  test "on a short phone Edit history fills the screen and its versions scroll" do
    message = Message.create!(user: @bea, channel: @channel, edited_at: Time.current,
                              content: "<div>Latest words, edited one more time</div>")
    6.times do |n|
      MessageEdit.create!(message: message, edited_at: (n + 1).minutes.ago,
                          content: "<div>Earlier words number #{n}, before another edit came along</div>")
    end
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Latest words"
    sheet_action(message, "View edit history")

    dialog = find("[role='dialog']", text: "Original Version")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      assert_on_screen find("h2", text: "Edit History")
      assert_tappable_on_screen find_button("Close")
      original = find("span", text: "Original Version")
      page.execute_script("arguments[0].scrollIntoView({ block: 'end' })", original)
      assert_on_screen original
      assert_on_screen find("h2", text: "Edit History")
      click_button "Close"
    end
    assert_no_selector "[role='dialog']", text: "Edit History"
  end

  # PCORE-813: it fit, but Cancel and Create were 40px, and only a
  # full-screen dialog follows the iOS keyboard (--keyboard-inset)
  test "on a short phone with the keyboard up New section fills the screen and creates it" do
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_root_path(@organization)
    settled_center(sidebar_row(@channel))
    find("button[aria-label='Channel options']").click
    within("[data-sidebar-row-menu]") { click_button "New section" }

    dialog = find("[role='dialog']", text: "Section name")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      fill_in "Section name", with: "Projects"
      assert_on_screen find("h2", text: "New section")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Cancel")
      assert_tappable_on_screen find_button("Create")
      click_button "Create"
    end
    assert_no_selector "[role='dialog']"
    assert_equal [ "Projects" ], @user.sidebar_sections.pluck(:name)
  end

  # PCORE-813: with six sections the whole dialog scrolled and Create and
  # move sat 110px under the fold
  test "on a short phone with the keyboard up Move to section keeps the new section field on screen" do
    %w[Alpha Beta Gamma Delta Epsilon Zeta].each do |name|
      SidebarSection.create!(user: @user, organization: @organization, name: name)
    end
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_root_path(@organization)
    row = sidebar_row(@channel)
    settled_center(row)
    page.execute_script("arguments[0].scrollIntoView({ block: 'center' })", row)
    long_press(*settled_center(row))
    sheet = find("[data-channel-actions][style*='translateY(0']")
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until page.evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
    tap(sheet.find("button", text: "Move to section..."))

    dialog = find("[role='dialog']", text: "Move phone-room to a section")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      fill_in "Or a new section", with: "Later"
      assert_on_screen find("h2", text: "Move phone-room to a section")
      assert_tappable_on_screen find_button("Close")
      assert_on_screen find_field("Or a new section")
      assert_tappable_on_screen find_button("Create and move")
      list = find("ul[aria-label='Your sections']")
      assert_operator page.evaluate_script("arguments[0].scrollHeight - arguments[0].clientHeight", list), :>, 0
      click_button "Create and move"
    end
    assert_no_selector "[role='dialog']"
    section = @user.sidebar_sections.find_by!(name: "Later")
    assert_eventually { assert_equal section.id, ChannelMembership.find_by!(user: @user, channel: @channel).sidebar_section_id }
  end

  # PCORE-813: with a six-line message Save sat under the fold
  test "on a short phone the Scheduled tab's Edit fills the screen and saves" do
    content = (1..6).map { |n| "Line #{n} of a longer scheduled note" }.join("<br>")
    scheduled = ScheduledMessage.create!(user: @user, channel: @channel, send_at: 2.hours.from_now,
                                         content: "<div>#{content}</div>")
    phone(360, 740)
    log_in_as(@user)
    visit organization_organization_drafts_path(@organization)
    find("[role='tab']", text: "Scheduled").click
    click_button "Edit"

    dialog = find("[role='dialog']", text: "Edit scheduled message")
    phone(360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    assert_fills_screen(dialog, 360, SHORT_PHONE_KEYBOARD_UP_HEIGHT)
    within(dialog) do
      editor = find("trix-editor[aria-label='Edit scheduled message']")
      editor.click
      editor.send_keys([ :control, :end ], " and more")
      assert_on_screen find("h2", text: "Edit scheduled message")
      assert_tappable_on_screen find_button("Close")
      assert_tappable_on_screen find_button("Back")
      assert_tappable_on_screen find_button("Save")
      click_button "Save"
    end
    assert_no_selector "[role='dialog']"
    assert_eventually { assert_includes scheduled.reload.content.to_s, "and more" }
  end

  test "on a computer Create a poll and Forward message stay centered dialogs" do
    message = Message.create!(user: @bea, channel: @channel, content: "<div>Desktop words</div>")
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "trix-toolbar"
    find("button[aria-label='Create poll']:not(:disabled)").click
    assert_centered find("[role='dialog']", text: "Create a poll")
    assert_operator rect(find_button("Post poll", disabled: true))["height"], :<, 44
    click_button "Cancel"
    assert_no_selector "[role='dialog']"

    choose_message_action(find("#messages [data-message-id='#{message.id}']"), "Forward")
    assert_centered find("[role='dialog']", text: "Forward message")
    assert_operator rect(find_button("Forward", disabled: true))["height"], :<, 44
  end

  # Edit history's versions scroll inside the box on a computer too
  test "on a computer Edit history stays a centered dialog and its versions scroll" do
    message = Message.create!(user: @bea, channel: @channel, edited_at: Time.current, content: "<div>Desk words</div>")
    12.times do |n|
      MessageEdit.create!(message: message, edited_at: (n + 1).minutes.ago, content: "<div>Desk words #{n}</div>")
    end
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    choose_message_action(find("#messages [data-message-id='#{message.id}']"), "View edit history")

    dialog = find("[role='dialog']", text: "Original Version")
    box = rect(dialog)
    assert_operator box["left"], :>, 0
    assert_operator box["top"], :>, 0
    assert_operator box["bottom"], :<, page.evaluate_script("innerHeight")
    within(dialog) do
      original = find("span", text: "Original Version")
      page.execute_script("arguments[0].scrollIntoView({ block: 'end' })", original)
      assert_operator rect(original)["bottom"], :<=, rect(dialog)["bottom"]
      assert_operator rect(find("h2", text: "Edit History"))["top"], :>=, rect(dialog)["top"]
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

  def org_member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    user
  end

  def assert_fills_screen(dialog, width, height = KEYBOARD_UP_HEIGHT)
    assert_equal({ "left" => 0, "top" => 0, "width" => width, "height" => height },
      rect(dialog).slice("left", "top", "width", "height").transform_values(&:round))
  end

  def assert_centered(dialog)
    box = rect(dialog)
    viewport = page.evaluate_script("[innerWidth, innerHeight]")
    assert_operator box["left"], :>, 0
    assert_operator box["top"], :>, 0
    assert_operator box["width"], :<=, 512
    assert_operator box["bottom"], :<, viewport[1]
  end

  def center_of(selector)
    page.evaluate_script(<<~JS)
      (() => {
        const r = document.querySelector("#{selector}").getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      })()
    JS
  end

  def touch(type, x, y)
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: type == "touchEnd" ? [] : [ { x: x, y: y } ])
  end

  def long_press(x, y)
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
  end

  # Long-presses the message and taps the action in the sheet once it has
  # finished sliding up
  def sheet_action(message, label)
    long_press(*center_of("article[data-message-id='#{message.id}'] .prose"))
    sheet = find("[role='dialog'][aria-modal='true'][style*='translateY(0']", text: label)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until page.evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
    button = sheet.find("button", text: label, exact_text: true)
    # Report message is below the sheet's fold
    page.execute_script("arguments[0].scrollIntoView({ block: 'center' })", button)
    tap(button)
  end

  # A mouse click right after a long press is swallowed
  def tap(element)
    box = rect(element)
    x = box["left"] + box["width"] / 2
    y = box["top"] + box["height"] / 2
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  def sidebar_row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  # Sidebar rows move down as the rows above them load (PCORE-787)
  def settled_center(element)
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        box = rect(element)
        current = [ box["left"] + box["width"] / 2, box["top"] + box["height"] / 2 ]
        return current if current == previous
        previous = current
        sleep 0.2
      end
    end
  end

  # The sidebar saves a move in the background
  def assert_eventually
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    begin
      yield
    rescue Minitest::Assertion
      raise if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
      retry
    end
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
