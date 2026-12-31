require "application_system_test_case"

# Search from the sidebar, then open a result.
class MessageSearchSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("search-system@example.com", "Search System")
    @organization = create_organization("Search System Org")
    @channel = create_channel("search-system-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Kickoff agenda for the offsite</div>")
    @reply = Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Offsite moved to Thursday</div>")
    log_in_as(@user)
  end

  test "searching lists matches and opening a reply opens its thread" do
    visit organization_organization_root_path(@organization)

    fill_in "Search (in:, from:)", with: "offsite"

    within("[aria-label='Search results']") do
      assert_text "Kickoff agenda for the offsite"
      click_on "Offsite moved to Thursday"
    end

    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root, message: @reply.id)
    assert_no_selector "[aria-label='Search results']"
    assert_text "Offsite moved to Thursday"
  end

  test "opening a top-level message opens its channel" do
    visit organization_organization_root_path(@organization)

    fill_in "Search (in:, from:)", with: "kickoff"
    within("[aria-label='Search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("#messages") { assert_text "Kickoff agenda for the offsite" }
  end

  # On a phone the org home shows only the sidebar, and opening a
  # result used to change the URL while the sidebar stayed on screen.
  test "on a phone, opening a result from a freshly loaded org home slides the channel in" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"

    fill_in "Search (in:, from:)", with: "kickoff"
    within("[aria-label='Search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("main #messages") do
      assert_selector "[data-message-id='#{@root.id}'][data-link-highlight]", text: "Kickoff agenda for the offsite"
    end
  ensure
    clear_phone_emulation
  end

  def filter_fixture
    @general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: @general)
    @hello = Message.create!(user: @user, channel: @general, content: "<div>hello from general</div>")
    Message.create!(user: @user, channel: @channel, content: "<div>hello from the room</div>")
  end

  test "an in: filter shows as a chip, and removing it searches every channel again" do
    filter_fixture
    visit organization_organization_root_path(@organization)
    assert_selector "main", style: { transform: "none" }

    fill_in "Search (in:, from:)", with: "in:general hello"

    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "in #General" }
      assert_text "hello from general"
      assert_no_text "hello from the room"

      find("button[aria-label='Remove filter in #General']").click

      assert_text "hello from the room"
      assert_text "hello from general"
      assert_no_selector "[aria-label='Search filters']"
    end
    assert_field "Search (in:, from:)", with: "hello"
  end

  test "Search in this channel from the channel header fills in the search box" do
    filter_fixture
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    click_on "Search in this channel"

    assert_field "Search (in:, from:)", with: "in:#General ", focused: true
    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "in #General" }
      assert_text "hello from general"
      assert_no_text "hello from the room"
    end
  end

  # PCORE-943: Slack's Cmd/Ctrl+F, from the composer
  test "Mod+F in a channel opens the search scoped to it" do
    filter_fixture
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }
    # The composer has the focus on an open channel
    composer = find("trix-editor:focus")
    mac = evaluate_script("/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform)")

    composer.send_keys([ mac ? :meta : :control, "f" ])

    assert_field "Search (in:, from:)", with: "in:#General ", focused: true
    find_field("Search (in:, from:)").send_keys("hello")
    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "in #General" }
      assert_text "hello from general"
      assert_no_text "hello from the room"
    end
  end

  # On a phone the sidebar's box is a screen away, so the channel header has
  # a Search button that searches full-screen over the channel.
  test "on a phone, the channel header's Search opens prefilled, a result opens, and back returns to the channel" do
    filter_fixture
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }
    within("main #messages") { assert_text "hello from general" }

    find("main button[aria-label='Search']").click

    within("[data-search-overlay]") do
      assert_field "Search (in:, from:)", with: "in:#General ", focused: true
      # The caret is after the prefill, so typing adds to it
      find_field("Search (in:, from:)").send_keys("hello")
      assert_field "Search (in:, from:)", with: "in:#General hello"
      within("[aria-label='Search results']") do
        within("[aria-label='Search filters']") { assert_text "in #General" }
        assert_no_text "hello from the room"
        click_on "hello from general"
      end
    end

    assert_current_path organization_organization_channel_path(@organization, @general, message: @hello.id)
    assert_no_selector "[data-search-overlay]"
    within("main #messages") { assert_selector "[data-message-id='#{@hello.id}']" }

    page.go_back

    assert_current_path organization_organization_channel_path(@organization, @general)
    assert_no_selector "[data-search-overlay]"
    within("main #messages") { assert_text "hello from general" }
  ensure
    clear_phone_emulation
  end

  # A result row reads like a message: the author's avatar, the searched
  # words marked, and a file as a chip rather than ActionText's "[report.pdf]"
  test "on a phone, a result shows the author's avatar, the searched words marked and its file as a chip" do
    filter_fixture
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("q3"), filename: "report.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    file_message = Message.create!(user: @user, channel: @general,
      content: %(<div>Here is the quarterly report</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }

    find("main button[aria-label='Search']").click
    find_field("Search (in:, from:)").send_keys("Report")

    within("[data-search-overlay] [aria-label='Search results']") do
      row = find("[data-search-option]", text: "Here is the quarterly report")
      within(row) do
        assert_selector "[data-testid='user-avatar']", text: "S", style: { width: "36px", height: "36px" }
        assert_equal [ "report", "report" ], all("mark.search-highlight").map(&:text)
        assert_selector "[data-testid='search-result-file']", text: "report.pdf", count: 1
        assert_no_text "["
        # The filter isn't marked
        assert_no_selector "mark", text: "General"
      end
      row.click
    end

    assert_current_path organization_organization_channel_path(@organization, @general, message: file_message.id)
  ensure
    clear_phone_emulation
  end

  test "on a phone, closing the search returns to the same place in the channel" do
    filter_fixture
    30.times { |i| Message.create!(user: @user, channel: @general, content: "<div>filler line #{i}</div>") }
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }
    within("main #messages") { assert_text "filler line 29" }
    scroll_top = scroll_messages_to_middle

    find("main button[aria-label='Search']").click
    within("[data-search-overlay]") do
      assert_field "Search (in:, from:)", with: "in:#General ", focused: true
      find("button[aria-label='Close search']").click
    end

    assert_no_selector "[data-search-overlay]"
    assert_current_path organization_organization_channel_path(@organization, @general)
    assert_equal scroll_top, evaluate_script("document.getElementById('messages').scrollTop")
  ensure
    clear_phone_emulation
  end

  test "on a phone, a thread's Search opens prefilled with its channel over the thread" do
    filter_fixture
    emulate_phone
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Offsite moved to Thursday"

    # The thread's, portalled out of main, not the channel's under it
    find("button[aria-label='Search']:not(main *)").click

    within("[data-search-overlay]") do
      assert_field "Search (in:, from:)", with: "in:#search-system-room ", focused: true
      find("button[aria-label='Close search']").click
    end
    assert_no_selector "[data-search-overlay]"
    assert_text "Offsite moved to Thursday"
  ensure
    clear_phone_emulation
  end

  def directory_fixture
    @mine = Channel.create!(name: "zephyr-private", organization: @organization, created_by: @user, kind: :private_channel)
    @hidden = Channel.create!(name: "zephyr-hidden", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects.push(@mine, @hidden)
    ChannelMembership.find_or_create_by!(user: @user, channel: @mine)
    @colleague = create_user("search-system-zephyr@example.com", "Zephyr Ziegler")
    OrganizationMembership.create!(user: @colleague, organization: @organization, role: "member")
  end

  test "the box lists channels and people, and picking one opens it" do
    directory_fixture
    visit organization_organization_root_path(@organization)
    assert_selector "main", style: { transform: "none" }

    fill_in "Search (in:, from:)", with: "zephyr"
    within("[aria-label='Search results']") do
      within("ul[aria-label='People']") { assert_text "Zephyr Ziegler" }
      within("ul[aria-label='Channels']") do
        assert_no_text "zephyr-hidden"
        click_on "zephyr-private"
      end
    end

    assert_current_path organization_organization_channel_path(@organization, @mine)
    assert_no_selector "[aria-label='Search results']"

    fill_in "Search (in:, from:)", with: "ziegler"
    within("ul[aria-label='People']") { click_on "Zephyr Ziegler" }

    assert_no_current_path organization_organization_channel_path(@organization, @mine)
    assert_current_path %r{/organizations/#{@organization.id}/channels/\d+\z}
    dm = Channel.find(current_path[/\d+\z/])
    @created_objects << dm
    assert dm.dm?
    assert_equal [ @user.id, @colleague.id ].sort, dm.users.pluck(:id).sort
  end

  test "on a phone, picking a channel from the box slides it in" do
    directory_fixture
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"

    fill_in "Search (in:, from:)", with: "zephyr"
    within("ul[aria-label='Channels']") { click_on "zephyr-private" }

    assert_current_path organization_organization_channel_path(@organization, @mine)
    assert_selector "main", style: { transform: "none" }
  ensure
    clear_phone_emulation
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # Scrolls the message list halfway and waits for it to stay put for 10
  # frames; returns where it settled
  def scroll_messages_to_middle
    evaluate_async_script(<<~JS)
      const done = arguments[0];
      const list = document.getElementById("messages");
      list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
      let last = -1, still = 0;
      const tick = () => {
        still = list.scrollTop === last ? still + 1 : 0;
        last = list.scrollTop;
        still >= 10 ? done(last) : requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    JS
  end

  def clear_phone_emulation
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
  end

  test "the focused box lists the filters, and has:link with a date narrows the matches" do
    linked = Message.create!(user: @user, channel: @channel, content: %(<div>Offsite venue <a href="https://example.com/venue">map</a></div>))
    visit organization_organization_root_path(@organization)

    find_field("Search (in:, from:)").click
    within("[aria-label='Search filters help']") do
      assert_text "has:link"
      assert_text "messages with a link"
      assert_text "in your DMs with someone"
    end

    fill_in "Search (in:, from:)", with: "offsite has:link after:2020-01-01"
    assert_no_selector "[aria-label='Search filters help']"
    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") do
        assert_text "has link"
        assert_text "after 2020-01-01"
      end
      assert_text "Offsite venue map"
      assert_no_text "Kickoff agenda for the offsite"
      assert_no_text "Offsite moved to Thursday"
    end
    assert linked.reload.has_link
  end

  # Slack's search start screen: the searches run before, kept on the device
  # (PCORE-845), so a phone needn't retype one
  test "on a phone, a recent search runs again from the empty box and its results load" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    find("main button[aria-label='Search']").click
    within("[data-search-overlay]") do
      find("button[aria-label='Clear search']").click
      fill_in "Search (in:, from:)", with: "offsite"
      within("[aria-label='Search results']") { assert_text "Kickoff agenda for the offsite" }
      find_field("Search (in:, from:)").send_keys(:enter)
      find("button[aria-label='Close search']").click
    end
    assert_no_selector "[data-search-overlay]"

    # Later, the search opens again
    find("main button[aria-label='Search']").click
    within("[data-search-overlay]") do
      find("button[aria-label='Clear search']").click
      assert_selector "[aria-label='Search shortcuts'] button", text: "has:link"
      within("[aria-label='Recent searches']") do
        recent = find("button", text: "offsite")
        assert_operator recent.evaluate_script("this.getBoundingClientRect().height"), :>=, 44
        recent.click
      end

      assert_field "Search (in:, from:)", with: "offsite"
      assert_no_selector "[aria-label='Recent searches']"
      within("[aria-label='Search results']") do
        assert_text "Kickoff agenda for the offsite"
        assert_text "Offsite moved to Thursday"
      end
    end
  ensure
    clear_phone_emulation
  end

  test "on a phone, tapping has:image narrows to messages with an image, and its chip takes it out again" do
    photo = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("png"), filename: "venue.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    plan = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("pdf"), filename: "plan.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    [ [ "Offsite venue photo", photo ], [ "Offsite plan", plan ] ].each do |text, blob|
      Message.create!(user: @user, channel: @channel,
        content: %(<div>#{text}</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    end
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    find("main button[aria-label='Search']").click
    # It opens with in:#search-system-room; taking that off lists the filters
    find("button[aria-label='Remove filter in #search-system-room']").click
    within("[data-search-overlay] [aria-label='Search filters help']") do
      option = find("button", text: "messages with an image")
      assert_operator option.evaluate_script("this.getBoundingClientRect().height"), :>=, 44
      option.click
    end
    assert_field "Search (in:, from:)", with: "has:image "
    find_field("Search (in:, from:)").send_keys("offsite")

    within("[data-search-overlay] [aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "has image" }
      assert_text "Offsite venue photo"
      assert_no_text "Offsite plan"
      assert_no_text "Kickoff agenda for the offsite"

      find("button[aria-label='Remove filter has image']").click

      assert_text "Offsite plan"
      assert_text "Kickoff agenda for the offsite"
      assert_no_selector "[aria-label='Search filters']"
    end
    assert_field "Search (in:, from:)", with: "offsite"
  ensure
    clear_phone_emulation
  end

  test "is:thread has:reaction finds only the reply with a reaction, and each shows as a chip" do
    other_root = Message.create!(user: @user, channel: @channel, content: "<div>offsite catering</div>")
    Reaction.create!(message: other_root, user: @user, emoji: "👍")
    Message.create!(user: @user, channel: @channel, thread_root: other_root, content: "<div>offsite catering is booked</div>")
    Reaction.create!(message: @reply, user: @user, emoji: "🎉")
    visit organization_organization_root_path(@organization)
    assert_selector "main", style: { transform: "none" }

    fill_in "Search (in:, from:)", with: "is:thread has:reaction offsite"

    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") do
        assert_text "in threads"
        assert_text "has reaction"
      end
      assert_text "Offsite moved to Thursday"
      assert_no_text "Kickoff agenda for the offsite"
      assert_no_text "offsite catering"

      find("button[aria-label='Remove filter in threads']").click

      assert_text "offsite catering"
      assert_text "Offsite moved to Thursday"
      assert_no_text "offsite catering is booked"
    end
    assert_field "Search (in:, from:)", with: "has:reaction offsite"
  end
end
