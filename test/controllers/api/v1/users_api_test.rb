require "test_helper"

# PATCH /api/v1/users/current needs the current password to change
# the email or password. Other fields save without it.
class Api::V1::UsersApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("test-users-api@example.com", "Test User")
    log_in_as(@user)
    @other_session = @user.sessions.create!(user_agent: "Other browser", ip_address: "10.0.0.2", last_seen_at: Time.current)
  end

  test "name, description and link previews save without the current password" do
    patch "/api/v1/users/current", params: { name: "Renamed", description: "Bio", show_link_previews: false }, as: :json

    assert_response :success
    @user.reload
    assert_equal "Renamed", @user.name
    assert_equal "Bio", @user.description
    assert_not @user.show_link_previews
    assert Session.exists?(@other_session.id)
    assert_not_includes response.parsed_body["user"].keys, "password_digest"
  end

  test "presence visibility saves without the current password" do
    assert @user.presence_visible

    patch "/api/v1/users/current", params: { presence_visible: false }, as: :json

    assert_response :success
    assert_not @user.reload.presence_visible
    assert_equal false, response.parsed_body.dig("user", "presence_visible")
  end

  test "the away email setting saves without the current password" do
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "away_digest_enabled")

    patch "/api/v1/users/current", params: { away_digest_enabled: false }, as: :json

    assert_response :success
    assert_not @user.reload.away_digest_enabled
    assert_equal false, response.parsed_body.dig("user", "away_digest_enabled")
  end

  # Settings → Notifications says the away email is off instead of offering it
  test "the current user says whether the server can send email" do
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "mail_configured")

    with_mail_not_configured do
      get "/api/v1/users/current", as: :json
      assert_equal false, response.parsed_body.dig("user", "mail_configured")
    end
  end

  test "a custom status is set, read back, hidden once expired and cleared" do
    expires_at = 1.hour.from_now.change(usec: 0)
    patch "/api/v1/users/current", params: { status_emoji: "📅", status_text: "  In a meeting ", status_expires_at: expires_at.iso8601 }, as: :json

    assert_response :success
    assert_equal "In a meeting", @user.reload.status_text
    get "/api/v1/users/current", as: :json
    user = response.parsed_body["user"]
    assert_equal [ "📅", "In a meeting", expires_at.iso8601 ], user.values_at("status_emoji", "status_text", "status_expires_at")

    # Travelling would outlive the login session, so the expiry moves instead
    @user.update_columns(status_expires_at: 1.minute.ago)
    get "/api/v1/users/current", as: :json
    assert_equal [ nil, nil, nil ], response.parsed_body["user"].values_at("status_emoji", "status_text", "status_expires_at")

    patch "/api/v1/users/current", params: { status_emoji: nil, status_text: nil, status_expires_at: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.custom_status
    assert_nil response.parsed_body.dig("user", "status_text")
  end

  test "pausing notifications is set, read back, reads as null once expired and cleared" do
    paused_until = 30.minutes.from_now.change(usec: 0)
    patch "/api/v1/users/current", params: { notifications_paused_until: paused_until.iso8601 }, as: :json

    assert_response :success
    assert_equal paused_until, @user.reload.notifications_paused_until
    assert_equal paused_until.iso8601, response.parsed_body.dig("user", "notifications_paused_until")
    get "/api/v1/users/current", as: :json
    assert_equal paused_until.iso8601, response.parsed_body.dig("user", "notifications_paused_until")

    # Travelling would outlive the login session, so the time moves instead
    @user.update_columns(notifications_paused_until: 1.minute.ago)
    get "/api/v1/users/current", as: :json
    assert_nil response.parsed_body.dig("user", "notifications_paused_until")
    assert_nil @user.reload.notifications_paused_until_active

    @user.update_columns(notifications_paused_until: paused_until)
    patch "/api/v1/users/current", params: { notifications_paused_until: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.notifications_paused_until
    assert_nil response.parsed_body.dig("user", "notifications_paused_until")
  end

  test "pausing and resuming notifications is broadcast on the user's notifications stream" do
    paused_until = 1.hour.from_now.change(usec: 0)
    assert_broadcast_on(NotificationsChannel.broadcasting_for(@user), { type: "notifications_paused", paused_until: paused_until.iso8601, paused_by_schedule: false, schedule_closes_at: nil }) do
      patch "/api/v1/users/current", params: { notifications_paused_until: paused_until.iso8601 }, as: :json
    end
    assert_broadcast_on(NotificationsChannel.broadcasting_for(@user), { type: "notifications_paused", paused_until: nil, paused_by_schedule: false, schedule_closes_at: nil }) do
      patch "/api/v1/users/current", params: { notifications_paused_until: nil }, as: :json
    end
  end

  test "the notification schedule is saved, returned and pauses notifications outside it" do
    @user.update!(time_zone: "Europe/Berlin")
    berlin = ActiveSupport::TimeZone["Europe/Berlin"]
    travel_to berlin.local(2026, 11, 28, 10, 0) do # a Saturday
      patch "/api/v1/users/current", params: { notification_schedule_days: User::SCHEDULE_WEEKDAYS,
        notification_schedule_start_minute: 9 * 60, notification_schedule_end_minute: 18 * 60 }, as: :json

      assert_response :success
      user = response.parsed_body["user"]
      assert_equal [ User::SCHEDULE_WEEKDAYS, 540, 1080 ],
        user.values_at("notification_schedule_days", "notification_schedule_start_minute", "notification_schedule_end_minute")
      assert_equal berlin.local(2026, 11, 30, 9, 0).iso8601, user["notifications_paused_until"]
      assert user["notifications_paused_by_schedule"]
      assert_nil user["notification_schedule_closes_at"]
    end

    travel_to berlin.local(2026, 11, 30, 12, 0) do
      get "/api/v1/users/current", as: :json
      assert_nil response.parsed_body.dig("user", "notifications_paused_until")
      assert_equal berlin.local(2026, 11, 30, 18, 0).iso8601, response.parsed_body.dig("user", "notification_schedule_closes_at")
    end

    patch "/api/v1/users/current", params: { notification_schedule_days: 0 }, as: :json
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Notification schedule days must include at least one day"
  end

  test "custom hours for each day are saved, returned and cleared with an empty list" do
    @user.update!(time_zone: "America/Chicago")
    chicago = ActiveSupport::TimeZone["America/Chicago"]
    travel_to chicago.local(2026, 11, 27, 14, 0) do # a Friday
      patch "/api/v1/users/current", params: { notification_schedule_days: User::SCHEDULE_WEEKDAYS,
        notification_schedule_start_minute: 9 * 60, notification_schedule_end_minute: 18 * 60,
        notification_schedule_hours: [ { day: 4, start_minute: 9 * 60, end_minute: 13 * 60 } ] }, as: :json

      assert_response :success
      user = response.parsed_body["user"]
      assert_equal [ { "day" => 4, "start_minute" => 540, "end_minute" => 780 } ], user["notification_schedule_hours"]
      assert_equal chicago.local(2026, 11, 30, 9, 0).iso8601, user["notifications_paused_until"]
      assert user["notifications_paused_by_schedule"]

      patch "/api/v1/users/current", params: { notification_schedule_hours: [ { day: 4, start_minute: 600, end_minute: 600 } ] }, as: :json
      assert_response :unprocessable_entity

      patch "/api/v1/users/current", params: { notification_schedule_hours: [] }, as: :json
      assert_response :success
      assert_nil response.parsed_body.dig("user", "notification_schedule_hours")
      assert_nil response.parsed_body.dig("user", "notifications_paused_until")
    end
  end

  test "a status without an expiry has none, and its text is at most 100 characters" do
    patch "/api/v1/users/current", params: { status_emoji: "🌴", status_text: "On vacation" }, as: :json
    assert_nil @user.reload.status_expires_at
    assert_equal "On vacation", response.parsed_body.dig("user", "status_text")

    patch "/api/v1/users/current", params: { status_text: "x" * 101 }, as: :json
    assert_response :unprocessable_entity
    assert_equal "On vacation", @user.reload.status_text
  end

  test "resending the unchanged email does not need the current password" do
    patch "/api/v1/users/current", params: { name: "Renamed", email: " Test-Users-API@example.com " }, as: :json

    assert_response :success
    assert_equal "Renamed", @user.reload.name
  end

  test "an email change without the current password is refused and changes nothing" do
    patch "/api/v1/users/current", params: { name: "Renamed", email: "taken-over@example.com" }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    @user.reload
    assert_equal "test-users-api@example.com", @user.email
    assert_equal "Test User", @user.name
  end

  test "an email change with a wrong current password is refused" do
    patch "/api/v1/users/current", params: { email: "taken-over@example.com", current_password: "wrong-password" }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert_equal "test-users-api@example.com", @user.reload.email
  end

  test "an email change with the current password saves" do
    patch "/api/v1/users/current", params: { email: "new-address@example.com", current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert_equal "new-address@example.com", @user.reload.email
    assert Session.exists?(@other_session.id)
  end

  test "a password change without the current password is refused and changes nothing" do
    patch "/api/v1/users/current", params: { password: "new-secret-1", password_confirmation: "new-secret-1" }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert @user.reload.authenticate("parletto-demo-42")
    assert Session.exists?(@other_session.id)
  end

  test "a password change with a wrong current password is refused" do
    patch "/api/v1/users/current",
      params: { current_password: "wrong-password", password: "new-secret-1", password_confirmation: "new-secret-1" }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert @user.reload.authenticate("parletto-demo-42")
    assert_not @user.authenticate("new-secret-1")
    assert Session.exists?(@other_session.id)
  end

  test "a password change with the current password saves and signs out other sessions" do
    patch "/api/v1/users/current",
      params: { current_password: "parletto-demo-42", password: "new-secret-1", password_confirmation: "new-secret-1" }, as: :json

    assert_response :success
    assert_equal true, response.parsed_body["password_changed"]
    assert @user.reload.authenticate("new-secret-1")
    assert_not Session.exists?(@other_session.id)
    assert_equal 1, @user.sessions.count

    # This session stays signed in.
    get "/api/v1/users/current", as: :json
    assert_response :success
  end

  test "a password change also works with the fields nested under user" do
    patch "/api/v1/users/current",
      params: { current_password: "parletto-demo-42", user: { password: "new-secret-1", password_confirmation: "new-secret-1" } }, as: :json

    assert_response :success
    assert @user.reload.authenticate("new-secret-1")
  end

  test "a mismatched confirmation is refused and keeps other sessions" do
    patch "/api/v1/users/current",
      params: { current_password: "parletto-demo-42", password: "new-secret-1", password_confirmation: "different-1" }, as: :json

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Password confirmation doesn't match Password"
    assert @user.reload.authenticate("parletto-demo-42")
    assert Session.exists?(@other_session.id)
  end

  test "a new password shorter than 8 characters or commonly used is refused" do
    %w[seven-7 qwertyuiop].each do |weak|
      patch "/api/v1/users/current",
        params: { current_password: "parletto-demo-42", password: weak, password_confirmation: weak }, as: :json

      assert_response :unprocessable_entity
      assert_equal [ "Password must be at least 8 characters and not a commonly used password" ], response.parsed_body["errors"]
      assert @user.reload.authenticate("parletto-demo-42")
      assert Session.exists?(@other_session.id)
    end
  end

  test "an uncommon 8-character new password is accepted" do
    patch "/api/v1/users/current",
      params: { current_password: "parletto-demo-42", password: "eight-88", password_confirmation: "eight-88" }, as: :json

    assert_response :success
    assert @user.reload.authenticate("eight-88")
  end

  test "the theme defaults to Match system, saves, and is rendered on <html>" do
    get "/api/v1/users/current", as: :json
    assert_equal "system", response.parsed_body.dig("user", "theme")

    patch "/api/v1/users/current", params: { theme: "dark" }, as: :json

    assert_response :success
    assert_equal "dark", @user.reload.theme
    assert_equal "dark", response.parsed_body.dig("user", "theme")

    get user_settings_appearance_path
    assert_select "html.dark[data-theme='dark']"

    patch "/api/v1/users/current", params: { theme: "light" }, as: :json
    get user_settings_appearance_path
    assert_select "html[data-theme='light']:not(.dark)"
  end

  test "an unknown theme is refused" do
    patch "/api/v1/users/current", params: { theme: "sepia" }, as: :json

    assert_response :unprocessable_entity
    assert_equal "system", @user.reload.theme
  end

  test "the time format defaults to Auto, saves 12h or 24h, and clears back to Auto" do
    get "/api/v1/users/current", as: :json
    assert response.parsed_body["user"].key?("time_format")
    assert_nil response.parsed_body.dig("user", "time_format")

    patch "/api/v1/users/current", params: { time_format: "24h" }, as: :json

    assert_response :success
    assert_equal "24h", @user.reload.time_format
    assert_equal "24h", response.parsed_body.dig("user", "time_format")

    patch "/api/v1/users/current", params: { user: { time_format: "12h" } }, as: :json
    assert_equal "12h", @user.reload.time_format

    patch "/api/v1/users/current", params: { time_format: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.time_format

    patch "/api/v1/users/current", params: { time_format: " " }, as: :json
    assert_response :success
    assert_nil @user.reload.time_format
  end

  test "an unknown time format is refused" do
    patch "/api/v1/users/current", params: { time_format: "36h" }, as: :json

    assert_response :unprocessable_entity
    assert_nil @user.reload.time_format
  end

  test "the skin tone defaults to neutral, saves a tone, and goes back to neutral" do
    get "/api/v1/users/current", as: :json
    assert_equal "neutral", response.parsed_body.dig("user", "skin_tone")

    patch "/api/v1/users/current", params: { skin_tone: "1f3fd" }, as: :json

    assert_response :success
    assert_equal "1f3fd", @user.reload.skin_tone
    assert_equal "1f3fd", response.parsed_body.dig("user", "skin_tone")

    get "/api/v1/users/current", as: :json
    assert_equal "1f3fd", response.parsed_body.dig("user", "skin_tone")

    patch "/api/v1/users/current", params: { user: { skin_tone: "1F3FF" } }, as: :json
    assert_equal "1f3ff", @user.reload.skin_tone

    patch "/api/v1/users/current", params: { skin_tone: "neutral" }, as: :json
    assert_response :success
    assert_nil @user.reload.skin_tone
    assert_equal "neutral", response.parsed_body.dig("user", "skin_tone")

    @user.update!(skin_tone: "1f3fb")
    patch "/api/v1/users/current", params: { skin_tone: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.skin_tone
  end

  test "an unknown skin tone is refused" do
    @user.update!(skin_tone: "1f3fc")

    [ "1f3fa", "dark", "1f44d", "1f3fb-1f3fc" ].each do |value|
      patch "/api/v1/users/current", params: { skin_tone: value }, as: :json

      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Skin tone is not a skin tone"
      assert_equal "1f3fc", @user.reload.skin_tone
    end
  end

  test "the notification sound defaults to on, turns off and back on" do
    assert_nil @user.notification_sound
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "notification_sound")

    patch "/api/v1/users/current", params: { notification_sound: false }, as: :json

    assert_response :success
    assert_equal false, @user.reload.notification_sound
    assert_equal false, response.parsed_body.dig("user", "notification_sound")

    get "/api/v1/users/current", as: :json
    assert_equal false, response.parsed_body.dig("user", "notification_sound")

    patch "/api/v1/users/current", params: { user: { notification_sound: true } }, as: :json
    assert_response :success
    assert_equal true, @user.reload.notification_sound
    assert_equal true, response.parsed_body.dig("user", "notification_sound")

    # Cleared, it is the default again
    patch "/api/v1/users/current", params: { notification_sound: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.notification_sound
    assert_equal true, response.parsed_body.dig("user", "notification_sound")
  end

  test "message previews in notifications default to on, turn off and back on" do
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "notification_previews")

    patch "/api/v1/users/current", params: { notification_previews: false }, as: :json

    assert_response :success
    assert_equal false, @user.reload.notification_previews
    assert_equal false, response.parsed_body.dig("user", "notification_previews")

    patch "/api/v1/users/current", params: { user: { notification_previews: true } }, as: :json
    assert_response :success
    assert_equal true, @user.reload.notification_previews

    # Never null: no setting is not a third state
    patch "/api/v1/users/current", params: { notification_previews: nil }, as: :json
    assert_response :unprocessable_entity
    assert_equal true, @user.reload.notification_previews
  end

  test "emoticon conversion defaults to on, saves off and on, and clears back to on" do
    assert_nil @user.convert_emoticons
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "convert_emoticons")

    patch "/api/v1/users/current", params: { convert_emoticons: false }, as: :json

    assert_response :success
    assert_equal false, @user.reload.convert_emoticons
    assert_equal false, response.parsed_body.dig("user", "convert_emoticons")

    get "/api/v1/users/current", as: :json
    assert_equal false, response.parsed_body.dig("user", "convert_emoticons")

    patch "/api/v1/users/current", params: { user: { convert_emoticons: true } }, as: :json
    assert_response :success
    assert_equal true, @user.reload.convert_emoticons
    assert_equal true, response.parsed_body.dig("user", "convert_emoticons")

    # Cleared, it is the default again
    patch "/api/v1/users/current", params: { convert_emoticons: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.convert_emoticons
    assert_equal true, response.parsed_body.dig("user", "convert_emoticons")
  end

  test "the message display defaults to clean, saves compact, and clears back to clean" do
    assert_nil @user.message_display
    get "/api/v1/users/current", as: :json
    assert_equal "clean", response.parsed_body.dig("user", "message_display")

    patch "/api/v1/users/current", params: { message_display: "compact" }, as: :json

    assert_response :success
    assert_equal "compact", @user.reload.message_display
    assert_equal "compact", response.parsed_body.dig("user", "message_display")

    get "/api/v1/users/current", as: :json
    assert_equal "compact", response.parsed_body.dig("user", "message_display")

    patch "/api/v1/users/current", params: { user: { message_display: "clean" } }, as: :json
    assert_response :success
    assert_equal "clean", @user.reload.message_display

    patch "/api/v1/users/current", params: { message_display: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.message_display
    assert_equal "clean", response.parsed_body.dig("user", "message_display")
  end

  test "an unknown message display is refused" do
    @user.update!(message_display: "compact")

    patch "/api/v1/users/current", params: { message_display: "cozy" }, as: :json

    assert_response :unprocessable_entity
    assert_equal "compact", @user.reload.message_display
  end

  test "quick reactions default to null, save a list, and clear back to most recent" do
    assert_nil @user.quick_reactions
    get "/api/v1/users/current", as: :json
    assert response.parsed_body["user"].key?("quick_reactions")
    assert_nil response.parsed_body.dig("user", "quick_reactions")

    patch "/api/v1/users/current", params: { quick_reactions: [ "👀", "🎉", ":party-parrot:" ] }, as: :json

    assert_response :success
    assert_equal [ "👀", "🎉", ":party-parrot:" ], @user.reload.quick_reactions
    assert_equal [ "👀", "🎉", ":party-parrot:" ], response.parsed_body.dig("user", "quick_reactions")
    assert_equal '["👀","🎉",":party-parrot:"]', @user.read_attribute_before_type_cast(:quick_reactions)

    get "/api/v1/users/current", as: :json
    assert_equal [ "👀", "🎉", ":party-parrot:" ], response.parsed_body.dig("user", "quick_reactions")

    patch "/api/v1/users/current", params: { user: { quick_reactions: [] } }, as: :json
    assert_response :success
    assert_equal [], @user.reload.quick_reactions

    patch "/api/v1/users/current", params: { quick_reactions: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.quick_reactions
    assert_nil @user.read_attribute_before_type_cast(:quick_reactions)
    assert_nil response.parsed_body.dig("user", "quick_reactions")
  end

  test "quick reactions are refused when too long, not an array, or not all emoji strings" do
    @user.update!(quick_reactions: [ "👀" ])

    [
      Array.new(User::QUICK_REACTIONS_MAX + 1) { |i| ":e#{i}:" },
      "👀",
      { "first" => "👀" },
      [ "👀", 1 ],
      [ "👀", { "emoji" => "🎉" } ],
      [ "👀", " " ],
      [ "x" * (User::RECENT_EMOJI_LENGTH_MAX + 1) ]
    ].each do |value|
      patch "/api/v1/users/current", params: { quick_reactions: value }, as: :json

      assert_response :unprocessable_entity, "#{value.inspect} should be refused"
      assert_equal [ "👀" ], @user.reload.quick_reactions
    end

    patch "/api/v1/users/current", params: { quick_reactions: Array.new(User::QUICK_REACTIONS_MAX) { |i| ":e#{i}:" } }, as: :json
    assert_response :success
    assert_equal User::QUICK_REACTIONS_MAX, @user.reload.quick_reactions.length
  end

  test "the time zone round-trips, shows on message authors, and clears" do
    get "/api/v1/users/current", as: :json
    assert_nil response.parsed_body.dig("user", "time_zone")

    patch "/api/v1/users/current", params: { time_zone: "America/Sao_Paulo" }, as: :json

    assert_response :success
    assert_equal "America/Sao_Paulo", @user.reload.time_zone
    assert_equal "America/Sao_Paulo", response.parsed_body.dig("user", "time_zone")

    get "/api/v1/users/current", as: :json
    assert_equal "America/Sao_Paulo", response.parsed_body.dig("user", "time_zone")

    # The user popover reads it from the message's author
    @organization = create_organization("Time Zone Org")
    channel = create_channel("time-zones")
    ChannelMembership.create!(channel: channel, user: @user)
    message = Message.create!(user: @user, channel: channel, content: "<div>Morning</div>")
    @created_objects << message
    log_in_as(@user)
    get "/api/v1/channels/#{channel.id}/messages", as: :json
    assert_response :success
    author = response.parsed_body["messages"].find { |m| m["id"] == message.id }["user"]
    assert_equal "America/Sao_Paulo", author["time_zone"]

    patch "/api/v1/users/current", params: { time_zone: "" }, as: :json
    assert_response :success
    assert_nil @user.reload.time_zone
  end

  test "an unknown time zone is refused" do
    @user.update!(time_zone: "Europe/Berlin")

    patch "/api/v1/users/current", params: { time_zone: "Mars/Olympus_Mons" }, as: :json

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Time zone is not a known time zone"
    assert_equal "Europe/Berlin", @user.reload.time_zone
  end

  test "title and pronouns round-trip, show on message authors and members, and clear" do
    get "/api/v1/users/current", as: :json
    assert_nil response.parsed_body.dig("user", "title")
    assert_nil response.parsed_body.dig("user", "pronouns")

    patch "/api/v1/users/current", params: { title: " Backend engineer ", pronouns: "she/her" }, as: :json

    assert_response :success
    assert_equal "Backend engineer", response.parsed_body.dig("user", "title")
    assert_equal "she/her", response.parsed_body.dig("user", "pronouns")
    get "/api/v1/users/current", as: :json
    assert_equal "Backend engineer", response.parsed_body.dig("user", "title")
    assert_equal "she/her", response.parsed_body.dig("user", "pronouns")

    # The user popover reads them from the message's author
    @organization = create_organization("Title Org")
    channel = create_channel("titles")
    ChannelMembership.create!(channel: channel, user: @user)
    message = Message.create!(user: @user, channel: channel, content: "<div>Hi</div>")
    @created_objects << message
    log_in_as(@user)
    get "/api/v1/channels/#{channel.id}/messages", as: :json
    assert_response :success
    author = response.parsed_body["messages"].find { |m| m["id"] == message.id }["user"]
    assert_equal "Backend engineer", author["title"]
    assert_equal "she/her", author["pronouns"]

    # And the members list from the owner's members endpoint
    get "/api/v1/organizations/#{@organization.id}/members", as: :json
    assert_response :success
    me = response.parsed_body["members"].find { |m| m["id"] == @user.id }
    assert_equal "Backend engineer", me["title"]

    patch "/api/v1/users/current", params: { title: "  ", pronouns: nil }, as: :json
    assert_response :success
    assert_nil @user.reload.title
    assert_nil @user.pronouns
  end

  test "the display name round-trips, names messages, DMs and pushes, keeps the full name for members and people search, and clears" do
    get "/api/v1/users/current", as: :json
    assert_nil response.parsed_body.dig("user", "display_name")
    assert_equal "Test User", response.parsed_body.dig("user", "shown_name")

    patch "/api/v1/users/current", params: { display_name: " Ana " }, as: :json

    assert_response :success
    assert_equal "Ana", response.parsed_body.dig("user", "display_name")
    assert_equal "Ana", response.parsed_body.dig("user", "shown_name")
    assert_equal "Test User", response.parsed_body.dig("user", "name")
    assert_equal "Ana", @user.reload.display_name

    @organization = create_organization("Display Name Org")
    other = create_user("display-name-other@example.com", "Bob Other")
    OrganizationMembership.create!(user: other, organization: @organization, role: "member")
    channel = create_channel("display-names")
    [ @user, other ].each { |user| ChannelMembership.create!(channel: channel, user: user) }
    message = Message.create!(user: @user, channel: channel, content: "<div>Hi</div>")
    @created_objects << message
    log_in_as(@user)

    # Messages show it as the author; the popover gets both names
    get "/api/v1/channels/#{channel.id}/messages", as: :json
    author = response.parsed_body["messages"].find { |m| m["id"] == message.id }["user"]
    assert_equal "Ana", author["name"]
    assert_equal "Test User", author["full_name"]
    assert_equal "Ana", author["display_name"]

    # The member list keeps name (its order and cursor) and adds display_name
    log_in_as(other)
    [ {}, { limit: 10 } ].each do |params|
      get "/api/v1/channels/#{channel.id}/members", params: params, as: :json
      rows = params.empty? ? response.parsed_body : response.parsed_body["members"]
      me = rows.find { |m| m["id"] == @user.id }
      assert_equal "Test User", me["name"]
      assert_equal "Ana", me["display_name"]
    end
    log_in_as(@user)

    # People search finds it by either name and returns both
    [ "ana", "test user" ].each do |query|
      get "/api/v1/people", params: { q: query }, as: :json
      person = response.parsed_body["people"].find { |p| p["id"] == @user.id }
      assert person, "#{query.inspect} should find the user"
      assert_equal "Test User", person["name"]
      assert_equal "Ana", person["display_name"]
    end

    # The other member's DM is named after it
    dm = Channel.find_or_create_dm([ other.id, @user.id ], @organization)
    @created_objects << dm
    log_in_as(other)
    get "/api/v1/channels/direct_messages", as: :json
    listed = response.parsed_body["channels"].find { |c| c["id"] == dm.id }
    assert_equal "Ana", listed["name"]
    assert_equal [ "Ana" ], listed["members"].map { |m| m["name"] }

    log_in_as(@user)
    patch "/api/v1/users/current", params: { display_name: "  " }, as: :json
    assert_response :success
    assert_nil @user.reload.display_name
    assert_equal "Test User", response.parsed_body.dig("user", "shown_name")
  end

  test "a display name over 50 characters is refused" do
    patch "/api/v1/users/current", params: { display_name: "x" * 51 }, as: :json

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Display name is too long (maximum is 50 characters)"
    assert_nil @user.reload.display_name
  end

  test "a title over 80 characters is refused" do
    patch "/api/v1/users/current", params: { title: "x" * 81 }, as: :json

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Title is too long (maximum is 80 characters)"
    assert_nil @user.reload.title
  end
end
