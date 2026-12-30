require "application_system_test_case"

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
end
