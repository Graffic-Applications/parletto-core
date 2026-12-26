require "application_system_test_case"

# On a phone the channel and thread composers fit the viewport, with
# the send button fully visible and no horizontal page scroll.
class MobileComposerLayoutSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("mobile-composer-system@example.com", "Mobile Composer System")
    @organization = create_organization("Mobile Composer Org")
    @channel = create_channel("mobile-composer-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Mobile root text</div>")
    Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Mobile reply text</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  [ 390, 360 ].each do |width|
    test "the channel composer fits a #{width}px touch screen" do
      emulate_phone(width)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Mobile root text"

      assert_composer_fits("form:has(trix-editor[input^='message_content_'])", width)
    end

    test "the thread composer fits a #{width}px touch screen" do
      emulate_phone(width)
      visit organization_organization_channel_thread_path(@organization, @channel, @root)
      assert_text "Mobile reply text"

      assert_composer_fits("form:has(trix-editor[input^='thread_message_content_'])", width)
    end
  end

  # Android Chrome shrinks the layout for the keyboard (interactive-widget),
  # iOS Safari only the visual viewport: keyboardInset.ts turns that gap
  # into --keyboard-inset, set here as Safari's 340px keyboard would
  # (PCORE-774). The thread and channel composers, the thread's "Also send"
  # row included, end above it.
  test "the composers end above an iOS Safari keyboard" do
    emulate_phone(390)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Mobile reply text"
    assert_includes find("meta[name='viewport']", visible: false)[:content], "interactive-widget=resizes-content"

    thread_form = "form:has(trix-editor[input^='thread_message_content_'])"
    assert_selector "#{thread_form} [data-testid='also-send-to-channel']"
    page.execute_script("document.documentElement.style.setProperty('--keyboard-inset', '340px')")
    assert_bottom_above(thread_form, 844 - 340)
    assert_bottom_above("#{thread_form} label:has([data-testid='also-send-to-channel'])", 844 - 340)

    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Mobile root text"
    assert_selector "main", style: { transform: "none" }
    page.execute_script("document.documentElement.style.setProperty('--keyboard-inset', '340px')")
    assert_bottom_above("form:has(trix-editor[input^='message_content_'])", 844 - 340)
  end

  # The toolbar buttons only narrow when the row is short of space.
  test "the toolbar buttons keep their full width on a desktop screen" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Mobile root text"
    # Trix renders its stock 14-button toolbar first; useTrixToolbar strips it
    # down to our 9 in a timeout after trix-initialize. Wait for that before
    # measuring, or a slow machine measures the stock toolbar.
    assert_selector "form trix-toolbar .trix-button-row .trix-button", count: 9
    # The channel pane also slides in on a full page load. Mid-slide
    # the fractional translateX makes a 32px button measure 31.99997,
    # so measure once the pane is at rest.
    assert_selector "main", style: { transform: "none" }

    widths = page.evaluate_script(<<~JS)
      [...document.querySelectorAll("form trix-toolbar .trix-button-row .trix-button")]
        .map((button) => button.getBoundingClientRect().width)
    JS
    assert_equal 9, widths.size
    assert widths.all? { |width| width == 32 }, "toolbar buttons narrowed on desktop: #{widths.inspect}"
  end

  # Create poll and Send later sit in the toolbar row, the size of
  # its buttons and on its line, and the Send later menu lists its items one
  # under another inside the viewport.
  [ 1280, 390 ].each do |width|
    test "the poll and send later buttons line up with the toolbar at #{width}px" do
      width < 768 ? emulate_phone(width) : cdp("Emulation.setDeviceMetricsOverride", width: width, height: 800, deviceScaleFactor: 1, mobile: false)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Mobile root text"
      assert_selector "form trix-toolbar .trix-button-row .trix-button", count: width < 640 ? 3 : 9
      assert_selector "form trix-toolbar [data-composer-actions] button[aria-label='Create poll']"
      assert_selector "main", style: { transform: "none" }

      rects = page.evaluate_script(<<~JS)
        (function() {
          const row = document.querySelector("form trix-toolbar .trix-button-row");
          const rect = (el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
          };
          return {
            bold: rect(row.querySelector(".trix-button")),
            poll: rect(row.querySelector("button[aria-label='Create poll']")),
            later: rect(row.querySelector("button[aria-label='Send later']")),
            send: row.querySelector("[data-trix-send-button]") && rect(row.querySelector("[data-trix-send-button]")),
          };
        })()
      JS
      size = width < 768 ? 44 : 32
      [ rects["bold"], rects["poll"], rects["later"] ].each do |rect|
        assert_equal [ size, size ], [ rect["width"].round, rect["height"].round ], rects.inspect
        assert_in_delta rects["bold"]["top"], rect["top"], 0.5, rects.inspect
      end
      assert_operator rects["poll"]["right"], :<=, rects["later"]["left"], rects.inspect
      assert_operator rects["later"]["right"], :<=, width, rects.inspect
      if width < 768
        assert_in_delta rects["send"]["top"], rects["later"]["top"], 0.5, rects.inspect
        assert_operator rects["later"]["right"], :<=, rects["send"]["left"], rects.inspect
      end

      find("button[aria-label='Send later']").click
      items = page.evaluate_script(<<~JS)
        [...document.querySelectorAll("[role='menu'] [role='menuitem']")].map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, left: r.left, right: r.right };
        })
      JS
      assert_equal 3, items.size
      assert_equal items.map { |item| item["top"] }.sort, items.map { |item| item["top"] }, items.inspect
      assert_equal 3, items.map { |item| item["top"] }.uniq.size, items.inspect
      assert items.all? { |item| item["left"] >= 0 && item["right"] <= width }, items.inspect
    end
  end

  # The attach button, last in the row, was hidden beneath the
  # pinned Create poll, Send later and Send buttons, so a DM on a phone showed
  # no way to attach a photo. It sits beside the link button now (PCORE-459),
  # the pair pinned so both stay in view and tappable with the row at rest and
  # scrolled to its end, clear of the buttons pinned at the right.
  [ 390, 360 ].each do |width|
    test "the attach button is in view and tappable in DM and channel composers at #{width}px" do
      other = create_user("mobile-composer-other@example.com", "Mobile Other")
      third = create_user("mobile-composer-third@example.com", "Mobile Third")
      [ other, third ].each { |user| OrganizationMembership.create!(user: user, organization: @organization, role: "member") }
      dm = Channel.find_or_create_dm([ @user.id, other.id ], @organization)
      group = Channel.find_or_create_dm([ @user.id, other.id, third.id ], @organization)
      emulate_phone(width)

      [ dm, group, @channel ].each do |channel|
        visit organization_organization_channel_path(@organization, channel)
        within("form:has(trix-editor[input='message_content_#{channel.id}'])") do
          assert_selector "trix-toolbar .trix-button-row .trix-button", count: 3
          assert_selector "button[aria-label='Create poll']"
          assert_selector "button[aria-label='Send message']"
        end

        [ 0, 10_000 ].each do |scroll|
          layout = nil
          page.document.synchronize do
            layout = attach_layout(channel, scroll)
            raise Capybara::ExpectationNotMet, layout.inspect unless layout["tappable"].values.all?
          end
          assert_equal [ 44, 44 ], layout["attach"].values_at("width", "height"), layout.inspect
          assert_operator layout["attach"]["left"], :>=, 0, layout.inspect
          assert_operator layout["attach"]["right"], :<=, layout["poll"]["left"], layout.inspect
          assert_in_delta layout["link"]["right"], layout["attach"]["left"], 1, layout.inspect
        end
      end
    end
  end

  # On the owner's phone, with the composer not focused, the link button
  # opened the popover above the composer, then the keyboard came up for its
  # input, the app's webview shrank (Keyboard resize: native) and the composer
  # moved up under the popover, whose bottom went behind the keyboard
  # (PCORE-680). Shrinking the viewport stands in for the keyboard here.
  [ false, true ].each do |focused|
    test "the link popover stays above the composer when the keyboard opens, composer #{focused ? '' : 'not '}focused" do
      emulate_phone(390)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Mobile root text"
      form = "form:has(trix-editor[input='message_content_#{@channel.id}'])"
      assert_selector "#{form} trix-toolbar .trix-button-row .trix-button", count: 3
      assert_selector "main", style: { transform: "none" }
      if focused
        find("#{form} trix-editor").click
        assert_selector "#{form} trix-editor:focus"
      else
        assert_no_selector "#{form} trix-editor:focus"
      end

      find("#{form} trix-toolbar .trix-button--icon-link").click
      assert_selector "[data-trix-link-popover] input#trix-link-text:focus"
      assert_link_popover_above_composer(form, 844)

      cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 450, deviceScaleFactor: 3, mobile: true)
      assert_link_popover_above_composer(form, 450)

      find("[data-trix-link-popover] input#trix-link-text").send_keys("docs")
      find("[data-trix-link-popover] input#trix-link-url").send_keys("example.com")
      within("[data-trix-link-popover]") { click_button "Add Link" }
      assert_no_selector "[data-trix-link-popover]"
      assert_selector "#{form} trix-editor a[href='https://example.com']", text: "docs"
    end
  end

  # The owner's phone showed a sliver of a scrollbar under the toolbar: eleven
  # 44px buttons don't fit. Below 640px bold to the lists sit behind one "Aa"
  # button (PCORE-643), so the row fits with nothing scrolled out of view, and
  # the popover opens above it in full.
  [ 360, 375, 390 ].each do |width|
    test "the toolbar fits a #{width}px phone without scrolling and Aa opens the formatting buttons" do
      emulate_phone(width)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Mobile root text"
      within("form:has(trix-editor[input='message_content_#{@channel.id}'])") do
        assert_selector "trix-toolbar .trix-button-row .trix-button", count: 3
        assert_selector "button[aria-label='Send message']"
      end
      assert_selector "main", style: { transform: "none" }

      row = toolbar_row_layout
      assert_equal row["clientWidth"], row["scrollWidth"], row.inspect
      row["buttons"].each do |name, button|
        assert button["tappable"], "#{name} is covered: #{row.inspect}"
        assert_operator button["left"], :>=, 0, row.inspect
        assert_operator button["right"], :<=, width, row.inspect
      end

      find("button[aria-label='Text formatting']").click
      assert_selector "[role='group'][aria-label='Text formatting']"
      menu = page.evaluate_script(<<~JS)
        (function() {
          const menu = document.querySelector("form trix-toolbar .trix-format-menu");
          const toggle = document.querySelector("form button[aria-label='Text formatting']").getBoundingClientRect();
          const r = menu.getBoundingClientRect();
          return {
            menu: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
            toggleTop: toggle.top,
            buttons: [...menu.querySelectorAll("button")].map((button) => {
              const b = button.getBoundingClientRect();
              const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
              return { title: button.title, width: Math.round(b.width), tappable: button.contains(hit) };
            }),
          };
        })()
      JS
      assert_equal %w[Bold Italic Strikethrough Code Bullets Numbers Emoji], menu["buttons"].map { |button| button["title"] }
      assert menu["buttons"].all? { |button| button["tappable"] && button["width"] == 44 }, menu.inspect
      assert_operator menu["menu"]["bottom"], :<=, menu["toggleTop"], menu.inspect
      assert_operator menu["menu"]["left"], :>=, 0, menu.inspect
      assert_operator menu["menu"]["right"], :<=, width, menu.inspect

      find(".trix-format-menu button[title='Bold']").click
      find("trix-editor").send_keys("strong words")
      assert_selector "trix-editor strong", text: "strong words"
    end
  end

  # The owner found the one-line composer cramped on a phone (PCORE-644): below
  # 640px the empty box is two lines tall, still grows with what is typed, and
  # the newest message stays in view above it.
  test "the empty channel composer is two lines tall at 375px and grows with content" do
    30.times { |i| Message.create!(user: @user, channel: @channel, content: "<div>Filler message #{i}</div>") }
    Message.create!(user: @user, channel: @channel, content: "<div>Newest mobile message</div>")
    emulate_phone(375)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Newest mobile message"
    form = "form:has(trix-editor[input='message_content_#{@channel.id}'])"
    within(form) { assert_selector "button[aria-label='Send message']" }
    assert_selector "main", style: { transform: "none" }

    empty = editor_box(form)
    assert_two_lines empty

    newest = page.evaluate_script(<<~JS, form)
      (function(formSelector) {
        const text = [...document.querySelectorAll("p, div")].reverse()
          .find((el) => el.children.length === 0 && el.textContent.trim() === "Newest mobile message");
        return { bottom: text.getBoundingClientRect().bottom, formTop: document.querySelector(formSelector).getBoundingClientRect().top };
      })(arguments[0])
    JS
    assert_operator newest["bottom"], :<=, newest["formTop"], newest.inspect

    page.execute_script(<<~JS, form)
      document.querySelector(`${arguments[0]} trix-editor`).editor.insertHTML("<div>one<br>two<br>three<br>four</div>")
    JS
    grown = nil
    page.document.synchronize do
      grown = editor_box(form)
      raise Capybara::ExpectationNotMet, grown.inspect unless grown["height"] > empty["height"]
    end
    assert_operator grown["height"], :<=, 844 * 0.4, grown.inspect
  end

  test "the empty thread composer is two lines tall at 375px" do
    emulate_phone(375)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Mobile reply text"
    form = "form:has(trix-editor[input^='thread_message_content_'])"
    within(form) { assert_selector "button[aria-label='Send message']" }

    assert_two_lines editor_box(form)
  end

  test "the empty composer keeps its desktop height at 1280px" do
    cdp("Emulation.setDeviceMetricsOverride", width: 1280, height: 800, deviceScaleFactor: 1, mobile: false)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Mobile root text"
    form = "form:has(trix-editor[input='message_content_#{@channel.id}'])"
    within(form) { assert_selector "trix-toolbar .trix-button-row .trix-button", count: 9 }

    box = editor_box(form)
    assert_equal "128px", box["minHeight"], box.inspect
    assert_equal 128, box["height"].round, box.inspect
  end

  test "the toolbar is unchanged at 1280px, with no Aa button" do
    cdp("Emulation.setDeviceMetricsOverride", width: 1280, height: 800, deviceScaleFactor: 1, mobile: false)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Mobile root text"
    assert_selector "form trix-toolbar .trix-button-row .trix-button", count: 9
    assert_no_selector "button[aria-label='Text formatting']"
    assert_no_selector ".trix-format-menu", visible: :all
    titles = page.evaluate_script(<<~JS)
      [...document.querySelectorAll("form trix-toolbar .trix-button-row .trix-button")].map((button) => button.title)
    JS
    assert_equal %w[Bold Italic Strikethrough Link Attach\ Files Emoji Code Bullets Numbers], titles
  end

  private

  # The composer editor's rendered height, its min-height, and the line height,
  # padding and border it is made of
  def editor_box(form_selector)
    page.evaluate_script(<<~JS, form_selector)
      (function(formSelector) {
        const editor = document.querySelector(`${formSelector} trix-editor`);
        const style = getComputedStyle(editor);
        const px = (name) => parseFloat(style[name]);
        return {
          height: editor.getBoundingClientRect().height,
          minHeight: style.minHeight,
          lineHeight: px("lineHeight"),
          chrome: px("paddingTop") + px("paddingBottom") + px("borderTopWidth") + px("borderBottomWidth"),
        };
      })(arguments[0])
    JS
  end

  # Room for two lines of text when empty, not three
  def assert_two_lines(box)
    assert_operator box["lineHeight"], :>, 0, box.inspect
    assert_in_delta 2 * box["lineHeight"] + box["chrome"], box["height"], 1, box.inspect
  end

  # The channel toolbar row's widths, and each control's box and whether a tap
  # at its centre lands on it
  def toolbar_row_layout
    page.evaluate_script(<<~JS)
      (function() {
        const row = document.querySelector("form trix-toolbar .trix-button-row");
        const buttons = {};
        for (const button of row.querySelectorAll("button")) {
          const r = button.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          buttons[button.getAttribute("aria-label") || button.title] = { left: r.left, right: r.right, tappable: button.contains(hit) };
        }
        return { scrollWidth: row.scrollWidth, clientWidth: row.clientWidth, buttons: buttons };
      })()
    JS
  end

  # The attach, poll and send buttons' boxes, and whether a tap at each centre
  # lands on it, with the toolbar row scrolled to `scroll`
  def attach_layout(channel, scroll)
    page.evaluate_script(<<~JS, "message_content_#{channel.id}", scroll)
      (function(input, scroll) {
        const form = document.querySelector(`form:has(trix-editor[input='${input}'])`);
        const row = form.querySelector("trix-toolbar .trix-button-row");
        row.scrollLeft = scroll;
        const buttons = {
          attach: row.querySelector(".trix-button--icon-attach"),
          link: row.querySelector(".trix-button--icon-link"),
          poll: row.querySelector("button[aria-label='Create poll']"),
          send: row.querySelector("[data-trix-send-button]"),
        };
        const result = { tappable: {} };
        for (const [name, button] of Object.entries(buttons)) {
          const r = button.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          result[name] = { left: r.left, right: r.right, width: Math.round(r.width), height: Math.round(r.height) };
          result.tappable[name] = button.contains(hit);
        }
        return result;
      })(arguments[0], arguments[1])
    JS
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone(width)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # The link popover ends above the composer's toolbar, wholly inside a
  # viewport of the given height. Retried while it repositions.
  def assert_link_popover_above_composer(form_selector, height)
    layout = nil
    page.document.synchronize do
      layout = page.evaluate_script(<<~JS)
        (function() {
          const popover = document.querySelector("[data-trix-link-popover]").getBoundingClientRect();
          const toolbar = document.querySelector(#{"#{form_selector} trix-toolbar".to_json}).getBoundingClientRect();
          return { top: popover.top, bottom: popover.bottom, toolbarTop: toolbar.top, innerHeight: window.innerHeight };
        })()
      JS
      ok = layout["innerHeight"] == height && layout["top"] >= 0 && layout["bottom"] <= layout["toolbarTop"]
      raise Capybara::ExpectationNotMet, "link popover misplaced: #{layout.inspect}" unless ok
    end
    assert_operator layout["bottom"], :<=, layout["toolbarTop"], layout.inspect
  end

  # The element ends at, or above, the given y (the keyboard's top edge).
  def assert_bottom_above(selector, y)
    bottom = nil
    page.document.synchronize do
      bottom = page.evaluate_script("document.querySelector(#{selector.to_json}).getBoundingClientRect().bottom")
      raise Capybara::ExpectationNotMet, "#{selector} ends at #{bottom}, keyboard at #{y}" if bottom > y + 0.5 || bottom < y - 200
    end
    assert_operator bottom, :<=, y + 0.5
  end

  # The toolbar, editor and send button all end inside the viewport, and the
  # send button is what a tap at its centre lands on. Retried like other
  # Capybara assertions while the toolbar is customised after mount.
  def assert_composer_fits(form_selector, width)
    within(form_selector) { assert_selector "button[aria-label='Send message']" }

    layout = nil
    page.document.synchronize do
      layout = composer_layout(form_selector)
      raise Capybara::ExpectationNotMet, "composer overflows: #{layout.inspect}" unless fits?(layout, width)
    end
    assert_equal width, layout["innerWidth"]
  end

  def fits?(layout, width)
    layout["innerWidth"] == width &&
      layout["scrollWidth"] <= width &&
      layout["rights"].values.all? { |right| right <= width } &&
      layout["sendLeft"] >= 0 &&
      layout["sendTappable"]
  end

  def composer_layout(form_selector)
    page.evaluate_script(<<~JS, form_selector)
      (function(formSelector) {
        const form = document.querySelector(formSelector);
        const right = (el) => Math.round(el.getBoundingClientRect().right * 10) / 10;
        const send = form.querySelector("button[aria-label='Send message']");
        const rect = send.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          rights: {
            form: right(form),
            toolbar: right(form.querySelector("trix-toolbar")),
            editor: right(form.querySelector("trix-editor")),
            send: right(send),
          },
          sendLeft: rect.left,
          sendTappable: send.contains(hit),
        };
      })(arguments[0])
    JS
  end
end
