require "application_system_test_case"
require "zlib"

# Slash commands in the composer. "/" opens a list of commands,
# /shrug sends the text with the shrug and /topic changes the header topic
# without sending a message. A bot's commands follow the built-ins
# and go to the bot instead of being sent.
class SlashCommandsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("slash-olive@example.com", "Olive Owner")
    @organization = create_organization("Slash Org")
    @channel = create_channel("release-planning")
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in on load; click once it is at rest
    assert_selector "main", style: { transform: "none" }
  end

  test "/shrug sends the text followed by the shrug" do
    editor = find("trix-editor")
    editor.click
    editor.send_keys("/shrug fine by me", :enter)

    within("#messages") { assert_selector "[data-message-id]", text: 'fine by me ¯\_(ツ)_/¯' }
    assert_includes @channel.messages.last.content.to_s, 'fine by me ¯\_(ツ)_/¯'
    assert_not_includes @channel.messages.last.content.to_s, "/shrug"
  end

  test "/topic picked from the list sets the header topic and sends nothing" do
    editor = find("trix-editor")
    editor.click
    editor.send_keys("/to")
    within("[role=listbox][aria-label='Command suggestions']") do
      assert_selector "[role=option][aria-selected=true]", text: "/topic [text]Set the channel topic"
    end

    editor.send_keys(:enter)
    assert_no_selector "[role=listbox][aria-label='Command suggestions']"
    editor.send_keys("Shipping on Friday", :enter)

    assert_selector "[data-testid=channel-topic]", text: "Shipping on Friday"
    assert_equal "Shipping on Friday", @channel.reload.description
    # Only the "set the channel description" line (PCORE-531)
    assert_equal 0, @channel.messages.written.count
    assert_equal [ Message::SYSTEM_DESCRIPTION_KIND ], @channel.messages.pluck(:kind)
    assert_equal "", editor.text
  end

  def bot_request(method, path, body = nil)
    uri = URI("#{Capybara.current_session.server.base_url}#{path}")
    request = Net::HTTP.const_get(method).new(uri)
    request.body = body.to_json if body
    request["Authorization"] = "Bearer #{@bot.token}"
    request["Accept"] = "application/json"
    request["Content-Type"] = "application/json"
    response = Net::HTTP.start(uri.host, uri.port) { |http| http.request(request) }
    assert_equal "200", response.code, response.body
    JSON.parse(response.body)
  end

  test "a bot's command picked from the list goes to the bot, with a confirmation and no message" do
    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploybot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    bot_request(:Put, "/api/v1/bot/commands", commands: [ { name: "deploy", args: "[env]", hint: "Deploy to an environment" } ])
    cursor = bot_request(:Get, "/api/v1/bot/events?after_id=0")["commands_cursor"]
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    editor = find("trix-editor")
    editor.click
    # The bot's commands may load after the keystrokes; the list opens then
    editor.send_keys("/dep")
    within("[role=listbox][aria-label='Command suggestions']") do
      assert_selector "[role=option][aria-selected=true]", text: "/deploy [env]\nDeploy to an environment\nDeploybot"
    end
    editor.send_keys(:enter)
    assert_no_selector "[role=listbox][aria-label='Command suggestions']"
    editor.send_keys("prod", :enter)

    assert_text "Sent /deploy to Deploybot"
    assert_equal "", editor.text
    assert_equal 0, @channel.messages.written.count
    events = bot_request(:Get, "/api/v1/bot/events?after_id=0&commands_after=#{CGI.escape(cursor)}")["events"]
    assert_equal [ [ "command", "deploy", "prod", @channel.id, @user.id ] ],
      events.map { |event| [ event["event"], event["name"], event["text"], event["channel_id"], event.dig("user", "id") ] }
  end

  def type_command(command, editor: nil)
    editor ||= find("trix-editor")
    editor.click
    # A space after the command closes the list of commands; on a cold page
    # it can still be open, and Enter would pick from it instead of sending
    editor.send_keys("#{command} ")
    assert_no_selector "[role=listbox][aria-label='Command suggestions']"
    editor.send_keys(:enter)
    editor
  end

  test "/join #channel joins the channel and opens it, sending nothing" do
    design = create_channel("design-crit")

    type_command("/join #design-crit")

    assert_current_path organization_organization_channel_path(@organization, design)
    assert_text "You joined #design-crit"
    assert ChannelMembership.exists?(user: @user, channel: design)
    assert_equal 0, @channel.messages.written.count
  end

  test "/msg @name text opens the DM with the text in its composer, unsent" do
    bo = create_user("slash-bo@example.com", "Bo Diaz")
    @created_objects << OrganizationMembership.create!(user: bo, organization: @organization, role: "member")

    type_command("/msg @Bo Diaz see you at 3")

    # The channel's own composer holds "/msg ... see you at 3" until the DM
    # is created and opened, so wait for the navigation before the DB or the
    # composer (PCORE-911)
    assert_no_current_path organization_organization_channel_path(@organization, @channel)
    dm = ChannelMembership.where(user: bo).map(&:channel).find(&:dm?)
    assert dm, "No DM with Bo"
    assert_current_path organization_organization_channel_path(@organization, dm)
    assert_selector "trix-editor[input='message_content_#{dm.id}']", text: "see you at 3"
    assert_equal 0, dm.messages.written.count
    assert_equal 0, @channel.messages.written.count
    assert_no_text "/msg"
  end

  test "/open #channel and /open @person open the channel and the DM, sending nothing" do
    design = create_channel("design-crit")
    ChannelMembership.create!(user: @user, channel: design)
    bo = create_user("slash-bo@example.com", "Bo Diaz")
    @created_objects << OrganizationMembership.create!(user: bo, organization: @organization, role: "member")

    type_command("/open #design-crit")
    assert_current_path organization_organization_channel_path(@organization, design)
    assert_selector "[data-channel-details]", text: "design-crit"

    type_command("/open @Bo Diaz")
    assert_no_current_path organization_organization_channel_path(@organization, design)
    dm = ChannelMembership.where(user: bo).map(&:channel).find(&:dm?)
    assert dm, "No DM with Bo"
    assert_current_path organization_organization_channel_path(@organization, dm)
    assert_selector "[data-channel-details]", text: "Bo Diaz"

    assert_equal 0, @channel.messages.written.count
    assert_equal 0, design.messages.written.count
    assert_equal 0, dm.messages.written.count
  end

  test "/open an unknown name or a private channel you're not in says so and sends nothing" do
    secret_room = create_channel("secret-room")
    secret_room.update!(kind: :private_channel)

    type_command("/open #secret-room")
    assert_text "There's no channel named #secret-room"
    assert_selector "trix-editor", text: "/open #secret-room"

    find("trix-editor").send_keys(*([ :backspace ] * "/open #secret-room ".length))
    assert_no_selector "trix-editor", text: "/open"
    type_command("/open @nobody")
    assert_text "There's no one named @nobody"

    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert_equal 0, @channel.messages.written.count
  end

  test "/mute mutes the channel and /unmute brings it back" do
    type_command("/mute")
    assert_text "Channel muted"
    membership = ChannelMembership.find_by!(user: @user, channel: @channel)
    assert_equal "muted", membership.reload.notification_level

    type_command("/unmute")
    assert_text "Notifying you of all messages"
    assert_equal "all", membership.reload.notification_level
    assert_equal 0, @channel.messages.written.count
  end

  test "/dnd 1 hour pauses notifications" do
    type_command("/dnd 1 hour")

    assert_text "Notifications paused until"
    paused_until = @user.reload.notifications_paused_until
    assert_in_delta 1.hour.from_now.to_f, paused_until.to_f, 120
    assert_equal 0, @channel.messages.written.count
  end

  test "/remind opens Remind me filled in and sets the reminder on a note to self" do
    type_command("/remind me tomorrow at 9 to send the release notes")

    within("[role=dialog]", text: "Remind me") do
      assert_field "Remind me to", with: "send the release notes"
      click_button "Set reminder"
    end

    assert_text "Reminder set for tomorrow at"
    reminder = MessageReminder.find_by!(user: @user)
    assert_equal 9, reminder.remind_at.in_time_zone(page.evaluate_script("Intl.DateTimeFormat().resolvedOptions().timeZone")).hour
    assert_equal @organization.channels.find_by!(self_dm_user_id: @user.id), reminder.message.channel
    assert_includes reminder.message.content.to_plain_text, "send the release notes"
    assert_equal 0, @channel.messages.written.count
  end

  test "/remind list shows only you your reminders, each with Delete, and sends nothing" do
    type_command("/remind me tomorrow at 9 to send the release notes")
    within("[role=dialog]", text: "Remind me") { click_button "Set reminder" }
    assert_text "Reminder set for tomorrow at"
    message = Message.create!(user: @user, channel: @channel, content: "<div>Ship the beta</div>")
    MessageReminder.create!(user: @user, message: message, remind_at: 2.hours.from_now)
    written = @channel.messages.written.count

    type_command("/remind list")
    within("[role=dialog]", text: "Your reminders") do
      assert_text "Only you can see these."
      within("ul[aria-label='Your reminders']") do
        assert_selector "li", count: 2
        assert_selector "li", text: "send the release notes"
        assert_selector "li", text: "Olive Owner's message in #release-planning"
        assert_selector "li", text: "Ship the beta"
      end
      find("button[aria-label='Delete reminder: send the release notes']").click
      within("ul[aria-label='Your reminders']") do
        assert_selector "li", count: 1
        assert_no_text "send the release notes"
      end
    end
    assert_equal [ message.id ], MessageReminder.where(user: @user).pluck(:message_id)
    assert_equal written, @channel.messages.written.count

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    type_command("/remind list")
    within("[role=dialog]", text: "Your reminders") do
      assert_selector "ul[aria-label='Your reminders'] li", count: 1, text: "Ship the beta"
      assert_no_text "send the release notes"
      find("button[aria-label='Delete reminder: Ship the beta']").click
      assert_text "You have no reminders."
    end
    assert_equal written, @channel.messages.written.count
  end

  # A plain grey PNG
  def png(width, height)
    chunk = ->(type, data) { [ data.bytesize ].pack("N") + type + data + [ Zlib.crc32(type + data) ].pack("N") }
    rows = ("\x00" + "\x80" * width) * height
    "\x89PNG\r\n\x1a\n".b +
      chunk.call("IHDR", [ width, height, 8, 0, 0, 0, 0 ].pack("NNCCCCC")) +
      chunk.call("IDAT", Zlib::Deflate.deflate(rows.b)) +
      chunk.call("IEND", "")
  end

  def post_photo(text)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new(png(80, 60)), filename: "#{text.parameterize}.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    Message.create!(user: @user, channel: @channel,
      content: %(<div>#{text}</div><action-text-attachment sgid="#{blob.attachable_sgid}" content-type="image/png" ) +
        %(filename="#{blob.filename}" filesize="#{blob.byte_size}" url="/uploads/#{blob.key}" presentation="gallery"></action-text-attachment>))
  end

  # As ThemeTest's: the test Chrome follows the OS and is reused
  def emulate_color_scheme(scheme)
    features = scheme ? [ { name: "prefers-color-scheme", value: scheme } ] : []
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: features)
  end

  # The save follows the page's change
  def wait_for_theme(theme)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until @user.reload.theme == theme
    end
  end

  def wait_for_user_loaded
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until page.evaluate_script(<<~JS)
        performance.getEntriesByType("resource")
          .some((e) => e.name.endsWith("/api/v1/users/current") && e.responseEnd > 0)
      JS
    end
    # The response is applied just after it arrives
    sleep 0.2
  end

  def add_member(email, name, role: "member")
    person = create_user(email, name)
    @created_objects << OrganizationMembership.create!(user: person, organization: @organization, role: role)
    ChannelMembership.create!(user: person, channel: @channel)
    person
  end

  test "/collapse hides every image in the conversation and /expand shows them, sending nothing" do
    photos = [ post_photo("First photo"), post_photo("Second photo") ]
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") { assert_selector "img.attachment__preview-image", count: 2 }

    type_command("/collapse")
    within("#messages") do
      assert_no_selector "img.attachment__preview-image"
      photos.each do |photo|
        assert_selector "article[data-message-id='#{photo.id}'] [data-media-toggle='collapsed']", text: /Show/
      end
    end

    type_command("/expand")
    within("#messages") do
      assert_selector "img.attachment__preview-image", count: 2
      assert_no_selector "[data-media-toggle='collapsed']"
    end
    assert_equal 2, @channel.messages.written.count
  end

  test "/who lists the channel's members to you only" do
    add_member("slash-bo@example.com", "Bo Diaz")

    type_command("/who")

    assert_text "2 members in #release-planning"
    assert_text "Olive Owner (you) and Bo Diaz"
    assert_equal 0, @channel.messages.written.count
  end

  test "/rename renames the channel as the Rename dialog does" do
    editor = type_command("/rename launch-week")

    assert_text "Channel renamed to launch-week"
    assert_equal "launch-week", @channel.reload.name
    assert_equal 0, @channel.messages.written.count
    assert_equal "", editor.text
  end

  test "/remove @person asks first and removes them; a member without permission is refused" do
    bo = add_member("slash-bo@example.com", "Bo Diaz")
    add_member("slash-cy@example.com", "Cy Lee")

    using_session(:bo) do
      log_in_as(bo)
      visit organization_organization_channel_path(@organization, @channel)
      assert_selector "main", style: { transform: "none" }
      # Loaded, not the sidebar's entry: the page knows Bo may not remove
      assert_text "Created by Olive Owner"
      editor = type_command("/remove @Cy Lee")
      assert_text "You can't remove people from this channel"
      # The text stays for another try
      assert_includes editor.text, "/remove @Cy Lee"
      assert ChannelMembership.exists?(user: User.find_by!(email: "slash-cy@example.com"), channel: @channel)
    end

    type_command("/kick @Bo Diaz")
    within("[role=alertdialog], [role=dialog]", text: "Remove Bo Diaz from #release-planning?") do
      click_button "Remove"
    end
    assert_text "Removed Bo Diaz from #release-planning"
    assert_not ChannelMembership.exists?(user: bo, channel: @channel)
  end

  # PCORE-958
  test "/shortcuts opens the keyboard shortcuts dialog and /prefs in a thread opens Preferences, sending nothing" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Thread starter</div>")
    refresh
    assert_selector "main", style: { transform: "none" }

    editor = type_command("/shortcuts")
    within("[role=dialog]", text: "Keyboard shortcuts") do
      within("section[aria-label='Slash commands']") do
        assert_text "/shortcuts"
        assert_text "/prefs"
      end
    end
    assert_equal "", editor.text
    find("body").send_keys(:escape)
    assert_no_selector "[role=dialog]", text: "Keyboard shortcuts"

    message = find("#messages [data-message-id='#{root.id}']")
    message.hover
    within(message) { find("button[aria-label='Reply in thread']").click }
    reply_composer = find("trix-editor[input='thread_message_content_#{root.id}']")
    type_command("/prefs", editor: reply_composer)
    assert_current_path "/user/settings"
    assert_field "Display Name"

    assert_equal [ root.id ], @channel.messages.pluck(:id)
  end

  # PCORE-969
  test "/invite_people opens the organization's invite form for an admin; a member is refused" do
    bo = add_member("slash-bo@example.com", "Bo Diaz")

    using_session(:bo) do
      log_in_as(bo)
      visit organization_organization_channel_path(@organization, @channel)
      assert_selector "main", style: { transform: "none" }
      assert_text "Created by Olive Owner"
      editor = type_command("/invite_people")
      assert_text "Only admins can invite people to the organization"
      # The text stays, and nothing is sent
      assert_includes editor.text, "/invite_people"
      assert_current_path organization_organization_channel_path(@organization, @channel)
    end

    editor = find("trix-editor")
    editor.click
    editor.send_keys("/invite_")
    within("[role=listbox][aria-label='Command suggestions']") do
      assert_selector "[role=option][aria-selected=true]",
        text: "/invite_peopleInvite people to the organization by email"
    end
    editor.send_keys(:enter, :enter)

    assert_current_path "/organizations/#{@organization.id}/settings/members"
    assert_text "Invite New Member"
    assert_selector "input#email:focus"
    assert_equal 0, @channel.messages.written.count
  end

  # PCORE-971
  test "/darkmode turns dark mode on and off, and /saved in a thread opens Saved, sending nothing" do
    emulate_color_scheme("light")
    root = Message.create!(user: @user, channel: @channel, content: "<div>Thread starter</div>")
    refresh
    assert_selector "main", style: { transform: "none" }
    assert_selector "html:not(.dark)"
    # The page's first read of the user, still Match system, would undo a
    # theme set before it lands
    wait_for_user_loaded

    editor = type_command("/darkmode")
    assert_selector "html.dark[data-theme='dark']"
    assert_equal "", editor.text
    wait_for_theme("dark")

    type_command("/darkmode")
    assert_selector "html:not(.dark)[data-theme='light']"
    wait_for_theme("light")

    message = find("#messages [data-message-id='#{root.id}']")
    message.hover
    within(message) { find("button[aria-label='Reply in thread']").click }
    reply_composer = find("trix-editor[input='thread_message_content_#{root.id}']")
    type_command("/saved", editor: reply_composer)
    assert_current_path "/organizations/#{@organization.id}/saved"

    assert_equal [ root.id ], @channel.messages.pluck(:id)
  ensure
    emulate_color_scheme(nil)
  end
end
