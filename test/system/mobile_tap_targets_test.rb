require "application_system_test_case"

# On a phone the channel header (its Back and Search; the name, which opens
# the channel details, and the topic under it split the row between them),
# thread header, "1 reply" row
# and composer toolbar controls each give a finger at least a 44x44px target,
# and the composer still fits the screen. So do the channel details'
# Close and tabs, the search Clear and the composer's Remove attachment,
# the checkbox and radio rows in settings, and the About Me and Members
# settings buttons.
class MobileTapTargetsSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  MIN = 44
  # Each pill's title lists who reacted
  REACTION_PILL = "button[title='Mobile Tap Targets']".freeze
  # Settings → Members: the invite's role radios, a guest's channels and the
  # two-factor filter
  ROLE_RADIOS = "label:has(> input[name='organization_invitation[role]'])".freeze
  GUEST_CHANNELS = "label:has(> input[name='organization_invitation[channel_ids][]'])".freeze
  TWO_FACTOR_FILTER = "label:has(> input[type='checkbox'])".freeze
  # Settings → About Me
  STATUS_PRESETS = "[aria-label='Suggested statuses'] button".freeze
  ABOUT_ME_BUTTONS = [ "Save Changes", "Save status", "Change password", "Set up two-factor sign-in", "Delete account" ].freeze
  REACTION_EMOJIS = %w[❤️ 👍 😂 🎉 👀 🙏 🔥 ✅].freeze

  def setup
    @created_objects = []
    @user = create_user("mobile-tap-targets@example.com", "Mobile Tap Targets")
    @organization = create_organization("Mobile Tap Targets Org")
    @channel = create_channel("mobile-tap-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Tap root text</div>")
    Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Tap reply text</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "channel header, thread reply row and composer controls are 44px on a 390px phone" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Tap root text"
    # Wait for useTrixToolbar to strip the stock toolbar down to Aa, link and
    # attach (the formatting buttons go behind Aa) and add the send button.
    assert_selector "form trix-toolbar .trix-button-row .trix-button", count: 3
    assert_selector "form button[aria-label='Send message']"

    assert_tap_targets(
      "button[aria-label='Back to channels']",
      "main button[aria-label='Search']",
      "form trix-toolbar .trix-button-row .trix-button",
      "form button[aria-label='Send message']",
      "form button[aria-label='Create poll']",
      "form button[aria-label='Send later']"
    )
    assert_tap_targets("button[data-thread-replies]")
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
    assert_name_and_topic_split_header
  end

  test "thread header back button is 44px on a 390px phone" do
    emulate_phone
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Tap reply text"

    assert_tap_targets("button[aria-label='Back']", "button[aria-label='Search']:not(main *)")
  end

  test "sidebar section actions and rows are 44px on a 390px phone" do
    emulate_phone
    visit organization_path(@organization)
    assert_selector "aside nav a", text: "mobile-tap-room"
    assert_selector "a[aria-label^='Search channels and direct messages']", text: "Browse"

    assert_tap_targets(
      "a[aria-label^='Search channels and direct messages']",
      "a[aria-label='New direct message']",
      "aside nav li a"
    )
    assert_tap_targets("[data-mobile-org-menu] button", text: @organization.name)
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  test "top bar Organization Settings, notifications bell and user avatar are 44px on a 390px phone" do
    emulate_phone
    visit organization_path(@organization)
    gear = "[data-mobile-org-menu] a[title='Organization Settings']"
    bell = "[data-mobile-org-menu] a[data-inbox-bell]"
    avatar = "[data-mobile-org-menu] button[data-you-button]"
    assert_selector gear
    assert_selector bell
    assert_selector avatar

    assert_tap_targets(gear, bell, avatar)
    # The visible 32px gear, bell (PCORE-597) and avatar sit 6px apart, the
    # avatar 16px from the right edge. The links don't overlap, and the bar
    # stays 48px plus its border.
    assert_equal [ [ 266, 298, 8, 40 ] ], element_rects("#{gear} > span")
    assert_equal [ [ 304, 336, 8, 40 ] ], element_rects("#{bell} > span")
    assert_equal [ [ 342, 374, 8, 40 ] ], element_rects("#{avatar} > span")
    assert_operator element_rects(gear).first[1], :<=, element_rects(bell).first[0]
    assert_operator element_rects(bell).first[1], :<=, element_rects(avatar).first[0]
    assert_equal [ [ WIDTH, 49 ] ], element_sizes("div.md\\:hidden[data-mobile-org-menu]")
  end

  test "Pinned dialog Close, search Clear and composer Remove attachment are 44px on a 390px phone" do
    Pin.create!(message: @root, channel: @channel, pinned_by: @user)
    emulate_phone

    visit organization_organization_root_path(@organization)
    fill_in "Search (in:, from:)", with: "tap"
    assert_tap_targets("button[aria-label='Clear search']")

    visit organization_organization_channel_path(@organization, @channel)
    # A phone's header has no Pinned button: it is in the channel details
    assert_selector "main", style: { transform: "none" }
    # "1 Pinned" opens them in a bottom sheet (PCORE-931)
    assert_tap_targets("[data-testid='channel-pinned-pill']")
    find("[data-testid='channel-pinned-pill']").click
    assert_tap_targets("[data-testid='pinned-messages-flyout'] button[aria-label='Close']")
    find("[data-testid='pinned-messages-flyout'] button[aria-label='Close']").click
    assert_no_selector "[data-testid='pinned-messages-flyout']"
    find("button[data-channel-details]").click
    find("[role='dialog'] [role='tab']", text: "Pinned").click
    assert_selector "[role='dialog'] ul[aria-label='Pinned messages']"
    assert_tap_targets("[role='dialog'] [role='tab']")
    assert_tap_targets("[role='dialog'] > button", text: "Close")
    find("[role='dialog'] > button", text: "Close").click
    assert_no_selector "[role='dialog']"

    insert_image
    assert_tap_targets("trix-editor figure.attachment--preview .attachment-delete")
    # A rounded border would round off the hit area too
    assert_corners_hit("trix-editor figure.attachment--preview .attachment-delete")
    find("trix-editor figure.attachment--preview .attachment-delete").click
    assert_no_selector "trix-editor figure"
  end

  # PCORE-786: these stay small to the eye, but a finger gets 44px
  test "search filter remove, thread channel line, member count and Get started dismiss are 44px on a 390px phone" do
    emulate_phone

    visit organization_organization_root_path(@organization)
    fill_in "Search (in:, from:)", with: "in:#mobile-tap-room tap"
    remove = "button[aria-label='Remove filter in #mobile-tap-room']"
    assert_selector remove
    # A 16px ✕ whose ::after spreads the hit area 14px each way
    assert_hit_area(remove)

    visit organization_organization_home_path(@organization)
    assert_selector "button[aria-label='Dismiss Get started']"
    assert_tap_targets("button[aria-label='Dismiss Get started']")

    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Tap reply text"
    # The whole "Thread / #channel" title, 44px tall, goes to the channel
    title = "div:has(> button[data-thread-channel])"
    assert_tap_targets(title)
    assert_corners_hit(title, target: "button[data-thread-channel]")

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    find("button[data-channel-details]").click
    assert_selector "[role='dialog'] dd button", text: "1 member"
    assert_tap_targets("[role='dialog'] dd button", text: "member")
  end

  test "search filter remove and Get started dismiss keep their size on desktop" do
    visit organization_organization_root_path(@organization)
    fill_in "Search (in:, from:)", with: "in:#mobile-tap-room tap"
    remove = "button[aria-label='Remove filter in #mobile-tap-room']"
    assert_selector remove
    assert_equal [ [ 16, 16 ] ], element_sizes(remove)
    assert_equal "none", page.evaluate_script("getComputedStyle(document.querySelector(arguments[0]), '::after').display", remove)

    visit organization_organization_home_path(@organization)
    assert_selector "button[aria-label='Dismiss Get started']"
    assert_equal [ [ 24, 24 ] ], element_sizes("button[aria-label='Dismiss Get started']")
  end

  # PCORE-791
  test "long-press sheet Close, its emoji picker Close and Report a problem are 44px on a 390px phone" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Tap root text"
    assert_selector "main", style: { transform: "none" }

    long_press(*center_of("article[data-message-id='#{@root.id}'] .prose div"))
    sheet = "[role='dialog'][aria-modal='true']"
    # Wait for the sheet to finish sliding up, so taps land on its buttons
    sheet_el = find("#{sheet}[style*='translateY(0']")
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until page.evaluate_script("arguments[0].getAnimations().length", sheet_el).zero?
    end
    assert_tap_targets("#{sheet} button[aria-label='Close']")
    # The header keeps its height: its two lines, pb-2 and the border
    text_height = element_sizes("#{sheet} div:has(> h3 + p)").first.last
    assert_equal text_height + 9, element_sizes("#{sheet} div:has(> div > h3 + p)").first.last

    # A finger tap, as a mouse click right after a long press is swallowed
    tap_at(*center_of("#{sheet} button[aria-label='More reactions']"))
    assert_selector "h3", text: "Choose emoji"
    picker_header = "div:has(> h3 + button[aria-label='Close'])"
    assert_tap_targets("#{picker_header} > button")
    # py-3 around the 28px title and the border, as before
    assert_equal 53, element_sizes(picker_header).first.last

    visit user_settings_path
    link = "a[href*='bug_report']"
    assert_selector link, text: "Report a problem"
    # A 14px tall link whose ::after spreads the hit area 16px up and down
    assert_hit_area(link)
  end

  test "Report a problem keeps its size on desktop" do
    visit user_settings_path
    link = "a[href*='bug_report']"
    assert_selector link, text: "Report a problem"
    assert_operator element_sizes(link).first.last, :<, 20
    assert_equal "none", page.evaluate_script("getComputedStyle(document.querySelector(arguments[0]), '::after').display", link)
  end

  # The pills share a flex-wrap row with the 44px thread reply row
  test "reaction pills are 44px on a 390px phone and wrap inside the message column" do
    add_reactions
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector REACTION_PILL, count: REACTION_EMOJIS.size

    assert_tap_targets(REACTION_PILL)
    assert_tap_targets("button[data-thread-replies]")
    overflow = page.evaluate_script(<<~JS, REACTION_PILL)
      [...document.querySelectorAll(arguments[0])].filter((pill) => {
        const row = pill.parentElement.parentElement.getBoundingClientRect();
        const r = pill.getBoundingClientRect();
        return r.left < row.left || r.right > row.right;
      }).length
    JS
    assert_equal 0, overflow, "reaction pills spill out of the message column"
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  test "reaction pills keep their size on desktop" do
    add_reactions
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector REACTION_PILL, count: REACTION_EMOJIS.size

    heights = element_sizes(REACTION_PILL).map(&:last).uniq
    assert_equal 1, heights.size, "pills differ in height: #{heights.inspect}"
    assert_operator heights.first, :<, MIN
  end

  test "Pinned dialog Close and search Clear keep their 16px size on desktop" do
    Pin.create!(message: @root, channel: @channel, pinned_by: @user)
    visit organization_organization_channel_path(@organization, @channel)

    fill_in "Search (in:, from:)", with: "tap"
    assert_equal [ [ 16, 16 ] ], element_sizes("button[aria-label='Clear search']")

    assert_selector "main", style: { transform: "none" }
    open_channel_details("Pinned")
    assert_selector "[role='dialog'] ul[aria-label='Pinned messages']"
    assert_equal [ [ 16, 16 ] ], element_sizes("[role='dialog'] > button", text: "Close")
  end

  # PCORE-790: settings checkbox and radio rows, box and text, are one 44px target
  test "settings checkbox and radio rows are 44px on a 390px phone" do
    emulate_phone

    visit organization_organization_settings_default_channels_path(@organization)
    rows = "ul[aria-label='Default channels'] li > label"
    assert_selector rows, text: "#mobile-tap-room"
    assert_tap_targets(rows)
    assert_selector "main", style: { transform: "none" }
    assert_corners_hit(rows)

    visit organization_organization_settings_members_path(@organization)
    assert_selector ROLE_RADIOS, count: 2
    assert_selector TWO_FACTOR_FILTER, text: "Without two-factor"
    assert_tap_targets(ROLE_RADIOS)
    assert_tap_targets(TWO_FACTOR_FILTER, text: "Without two-factor")
    choose "Guest"
    assert_selector GUEST_CHANNELS, text: "mobile-tap-room"
    assert_tap_targets(GUEST_CHANNELS)

    visit user_settings_notifications_path
    assert_selector "main", style: { transform: "none" }
    %w[user_away_digest_enabled user_presence_visible].each do |id|
      assert_selector "label[for='#{id}']"
      assert_tap_targets("label[for='#{id}']")
      page.execute_script("document.getElementById(arguments[0]).scrollIntoView({ block: 'center' })", id)
      assert_corners_hit("label[for='#{id}']")
    end
  end

  test "settings checkbox and radio rows keep their size on desktop" do
    visit organization_organization_settings_default_channels_path(@organization)
    rows = "ul[aria-label='Default channels'] li > label"
    assert_selector rows, text: "#mobile-tap-room"
    assert_equal [ 44 ], element_sizes(rows, text: "#mobile-tap-room").map(&:last)

    visit organization_organization_settings_members_path(@organization)
    assert_selector ROLE_RADIOS, count: 2
    assert_selector TWO_FACTOR_FILTER, text: "Without two-factor"
    assert_operator element_sizes(ROLE_RADIOS).map(&:last).max, :<, MIN
    assert_operator element_sizes(TWO_FACTOR_FILTER, text: "Without two-factor").map(&:last).max, :<, MIN
    choose "Guest"
    assert_selector GUEST_CHANNELS, text: "mobile-tap-room"
    assert_operator element_sizes(GUEST_CHANNELS).map(&:last).max, :<, MIN
  end

  # PCORE-806
  test "About Me and Members settings buttons are 44px on a 390px phone" do
    add_member
    emulate_phone

    visit user_settings_about_path
    # The page slides in; wait for it to settle so taps land where measured
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until page.evaluate_script("getComputedStyle(document.querySelector('main')).transform") == "none"
    end
    assert_selector STATUS_PRESETS, count: 4
    assert_tap_targets(STATUS_PRESETS, "button[aria-label^='Status emoji']", "a[href='/user/settings/export']")
    ABOUT_ME_BUTTONS.each { |label| assert_tap_targets("button", text: label) }
    # A 32px arrow whose ::after spreads the hit area 6px each way
    assert_hit_area("button[aria-label='Back to settings']")

    visit organization_organization_settings_members_path(@organization)
    assert_selector "button[aria-label='Actions for Tap Member']"
    assert_tap_targets("button[aria-label='Actions for Tap Member']")
    assert_tap_targets("button[type='submit']", text: "Send Invitation")
    assert_tap_targets("button[type='submit']", text: "Create invite link")
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  test "About Me and Members settings buttons keep their size on desktop" do
    add_member

    visit user_settings_about_path
    assert_selector STATUS_PRESETS, count: 4
    assert_operator element_sizes(STATUS_PRESETS).map(&:last).max, :<, MIN
    assert_equal [ [ 40, 40 ] ], element_sizes("button[aria-label^='Status emoji']")
    ABOUT_ME_BUTTONS.each do |label|
      assert_equal [ 40 ], element_sizes("button", text: label).map(&:last), label
    end
    assert_operator element_sizes("a[href='/user/settings/export']").first.last, :<, MIN

    visit organization_organization_settings_members_path(@organization)
    assert_selector "button[aria-label='Actions for Tap Member']"
    assert_equal [ [ 36, 36 ] ], element_sizes("button[aria-label='Actions for Tap Member']")
    assert_equal [ 40 ], element_sizes("button[type='submit']", text: "Send Invitation").map(&:last)
    assert_equal [ 40 ], element_sizes("button[type='submit']", text: "Create invite link").map(&:last)
  end

  private

  def add_member
    member = create_user("tap-member@example.com", "Tap Member")
    @created_objects << OrganizationMembership.create!(user: member, organization: @organization, role: "member")
  end

  def add_reactions
    REACTION_EMOJIS.each { |emoji| Reaction.create!(message: @root, user: @user, emoji: emoji) }
  end

  def insert_image
    png = Base64.strict_encode64(file_fixture("avatar.png").binread)
    find("trix-editor").click
    page.execute_script(<<~JS)
      const bytes = Uint8Array.from(atob("#{png}"), (c) => c.charCodeAt(0));
      const file = new File([bytes], "avatar.png", { type: "image/png" });
      document.querySelector("trix-editor").editor.insertFile(file);
    JS
    assert_selector "trix-editor figure.attachment--preview[data-trix-attachment*='data-trix-blob-id'] .attachment-delete"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def center_of(selector)
    page.evaluate_script(<<~JS, selector)
      (() => {
        const r = document.querySelector(arguments[0]).getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      })()
    JS
  end

  def long_press(x, y)
    cdp("Input.dispatchTouchEvent", type: "touchStart", touchPoints: [ { x: x, y: y } ])
    sleep 0.7 # past useLongPress's 500ms
    cdp("Input.dispatchTouchEvent", type: "touchEnd", touchPoints: [])
  end

  def tap_at(x, y)
    cdp("Input.dispatchTouchEvent", type: "touchStart", touchPoints: [ { x: x, y: y } ])
    cdp("Input.dispatchTouchEvent", type: "touchEnd", touchPoints: [])
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # Every element matching each selector (and containing text, if given) is
  # at least MIN x MIN.
  def assert_tap_targets(*selectors, text: nil)
    selectors.each do |selector|
      sizes = element_sizes(selector, text: text)
      assert sizes.any?, "nothing matched #{selector} #{text}"
      small = sizes.reject { |width, height| width >= MIN && height >= MIN }
      assert_empty small, "#{selector} under #{MIN}x#{MIN}: #{sizes.inspect}"
    end
  end

  # A tap just inside each corner of the element's box lands on the element
  # (or on target, inside it).
  def assert_corners_hit(selector, target: nil)
    hits = page.evaluate_script(<<~JS, selector, target)
      (() => {
        const el = document.querySelector(arguments[0]);
        const hit = arguments[1] ? el.querySelector(arguments[1]) : el;
        const r = el.getBoundingClientRect();
        return [[r.left + 1, r.top + 1], [r.right - 1, r.top + 1], [r.left + 1, r.bottom - 1], [r.right - 1, r.bottom - 1]]
          .map(([x, y]) => hit.contains(document.elementFromPoint(x, y)));
      })()
    JS
    assert_equal [ true ] * 4, hits, "#{selector} corners miss #{target || 'the element'}"
  end

  # With a topic the member can edit, the channel name and the topic stack in
  # the header's one row (PCORE-822): there is no room for two 44px targets,
  # so their tap areas split the whole header height, the name's above the
  # topic's, with no gap between them.
  def assert_name_and_topic_split_header
    hits = page.evaluate_script(<<~JS)
      (() => {
        const name = document.querySelector("button[data-channel-details]");
        const topic = document.querySelector("button[data-testid='channel-topic']");
        const header = name.closest("div.border-b").getBoundingClientRect();
        const x = topic.getBoundingClientRect().left + 30;
        const hits = [];
        for (let y = Math.ceil(header.top); y < header.bottom - 1; y++) {
          const el = document.elementFromPoint(x, y);
          hits.push(name.contains(el) ? "name" : topic.contains(el) ? "topic" : "other");
        }
        return hits;
      })()
    JS
    assert_equal %w[name topic], hits.chunk_while { |a, b| a == b }.map(&:first), hits.inspect
    assert_operator hits.count("name"), :>=, 28, hits.inspect
    assert_operator hits.count("topic"), :>=, 24, hits.inspect
  end

  # A tap anywhere in a MIN x MIN square around the element's center lands
  # on it, even if its own box is smaller.
  def assert_hit_area(selector)
    hits = page.evaluate_script(<<~JS, selector, MIN / 2 - 1)
      (() => {
        const el = document.querySelector(arguments[0]);
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2, d = arguments[1];
        return [[x - d, y - d], [x + d, y - d], [x - d, y + d], [x + d, y + d]]
          .map(([px, py]) => el.contains(document.elementFromPoint(px, py)));
      })()
    JS
    assert_equal [ true ] * 4, hits, "#{selector} has no #{MIN}px tap area"
  end

  # [left, right, top, bottom] of every element matching selector
  def element_rects(selector)
    page.evaluate_script(<<~JS, selector)
      [...document.querySelectorAll(arguments[0])].map((el) => {
        const rect = el.getBoundingClientRect();
        return [rect.left, rect.right, rect.top, rect.bottom].map(Math.round);
      })
    JS
  end

  # [width, height] of every element matching selector (and containing text)
  def element_sizes(selector, text: nil)
    page.evaluate_script(<<~JS, selector, text)
      [...document.querySelectorAll(arguments[0])]
        .filter((el) => !arguments[1] || el.textContent.includes(arguments[1]))
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return [Math.round(rect.width), Math.round(rect.height)];
        })
    JS
  end
end
