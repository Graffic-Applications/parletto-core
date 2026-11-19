require "test_helper"

class PresenceChannelTest < ActionCable::Channel::TestCase
  setup do
    # The test environment's null store would forget every connection
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new

    @user = users(:one)
    @teammate = users(:two)
    @organization = organizations(:one)
    @organization.organization_memberships.create!(user: @teammate, role: "member")
    @stream = Presence.stream(@organization.id)
    stub_connection current_user: @user
  end

  teardown do
    Rails.cache = @cache
  end

  def online(user)
    { type: "presence", user_id: user.id, online: true }
  end

  def offline(user)
    { type: "presence", user_id: user.id, online: false }
  end

  test "subscribing makes a member online and sends who is online" do
    Presence.connect(@organization.id, @teammate.id, "teammate-tab")

    assert_broadcast_on(@stream, online(@user)) do
      subscribe organization_id: @organization.id
    end

    assert subscription.confirmed?
    assert_has_stream @stream
    assert_equal "online", transmissions.last["type"]
    assert_equal [ @user.id, @teammate.id ].sort, transmissions.last["user_ids"].sort
  end

  test "rejects an organization the user is not a member of" do
    subscribe organization_id: organizations(:two).id

    assert subscription.rejected?
    assert_not Presence.connected?(organizations(:two).id, @user.id)
  end

  test "a hidden user is never reported online, but still sees the others" do
    @user.update!(presence_visible: false)
    Presence.connect(@organization.id, @teammate.id, "teammate-tab")

    assert_no_broadcasts(@stream) do
      subscribe organization_id: @organization.id
    end

    assert_equal [ @teammate.id ], transmissions.last["user_ids"]
    assert_equal [ @teammate.id ], Presence.online_user_ids(@organization)
  end

  test "presence never leaks into another organization" do
    subscribe organization_id: @organization.id

    assert_includes Presence.online_user_ids(@organization), @user.id
    assert_empty Presence.online_user_ids(organizations(:two))
  end

  test "closing one of several tabs keeps the user online" do
    Presence.connect(@organization.id, @user.id, "other-tab")

    assert_no_broadcasts(@stream) do
      subscribe organization_id: @organization.id
      unsubscribe
    end

    assert Presence.connected?(@organization.id, @user.id)
  end

  test "closing the last tab broadcasts offline" do
    subscribe organization_id: @organization.id

    assert_broadcast_on(@stream, offline(@user)) do
      unsubscribe
    end

    assert_not Presence.connected?(@organization.id, @user.id)
  end

  test "a connection that stops heartbeating expires" do
    freeze_time
    subscribe organization_id: @organization.id

    travel Presence::TTL + 1.second

    assert_not Presence.connected?(@organization.id, @user.id)
    assert_empty Presence.online_user_ids(@organization)
  end

  test "the heartbeat keeps a connection alive past the TTL" do
    freeze_time
    subscribe organization_id: @organization.id

    travel Presence::HEARTBEAT
    perform :heartbeat
    travel Presence::TTL - 1.second

    assert Presence.connected?(@organization.id, @user.id)
  end

  # An open tab, even a hidden one, means they are not away (AwayDigestJob)
  test "a heartbeat from a hidden page marks the user active, at most every five minutes" do
    freeze_time
    @user.update_column(:last_active_at, 1.hour.ago)
    subscribe organization_id: @organization.id
    perform :visibility, visible: false
    assert_equal Time.current, @user.reload.last_active_at

    travel 1.minute
    perform :heartbeat
    assert_equal 1.minute.ago, @user.reload.last_active_at

    travel User::ACTIVITY_THROTTLE
    perform :heartbeat
    assert_equal Time.current, @user.reload.last_active_at
  end

  test "a heartbeat after expiry brings the user back online" do
    freeze_time
    subscribe organization_id: @organization.id
    travel Presence::TTL + 1.second

    assert_broadcast_on(@stream, online(@user)) do
      perform :heartbeat
    end
  end

  # A page switched away from keeps its cable and stays online for
  # the others, but is no longer active, so Web Push reaches the device
  test "a subscription starts active and a hidden page stays online but not active" do
    subscribe organization_id: @organization.id
    assert Presence.active?(@organization.id, @user.id)

    assert_no_broadcasts(@stream) do
      perform :visibility, visible: false
    end

    assert Presence.connected?(@organization.id, @user.id)
    assert_includes Presence.online_user_ids(@organization), @user.id
    assert_not Presence.active?(@organization.id, @user.id)

    perform :visibility, visible: true
    assert Presence.active?(@organization.id, @user.id)
  end

  test "the heartbeat keeps a hidden page hidden" do
    freeze_time
    subscribe organization_id: @organization.id
    perform :visibility, visible: false

    travel Presence::TTL - 1.second
    perform :heartbeat
    travel Presence::TTL - 1.second

    assert Presence.connected?(@organization.id, @user.id)
    assert_not Presence.active?(@organization.id, @user.id)
  end

  test "a visible tab elsewhere keeps the user active while this one is hidden" do
    Presence.connect(@organization.id, @user.id, "desktop-tab")
    subscribe organization_id: @organization.id
    perform :visibility, visible: false

    assert Presence.active?(@organization.id, @user.id)

    Presence.disconnect(@organization.id, @user.id, "desktop-tab")
    assert_not Presence.active?(@organization.id, @user.id)
  end

  test "a page hidden once the user was removed drops out instead" do
    subscribe organization_id: @organization.id
    @user.organization_memberships.where(organization: @organization).destroy_all

    perform :visibility, visible: false

    assert_no_streams
    assert_not Presence.connected?(@organization.id, @user.id)
  end

  test "an entry written before visibility was tracked counts as active" do
    Rails.cache.write("presence/#{@organization.id}/#{@user.id}", { "old-tab" => Presence::TTL.from_now.to_i })

    assert Presence.connected?(@organization.id, @user.id)
    assert Presence.active?(@organization.id, @user.id)
  end

  test "a member removed from the organization goes offline on the next heartbeat" do
    subscribe organization_id: @organization.id
    @user.organization_memberships.where(organization: @organization).destroy_all

    assert_broadcast_on(@stream, offline(@user)) do
      perform :heartbeat
    end

    assert_no_streams
    assert_not Presence.connected?(@organization.id, @user.id)
  end

  # ActionCable's test stub records streams but drops their handlers, so this
  # calls the handler a broadcast on the stream runs for this subscriber
  test "relays teammates' updates to a member" do
    subscribe organization_id: @organization.id

    subscription.send(:relay, online(@teammate).as_json)

    assert_equal online(@teammate).as_json, transmissions.last
  end

  test "stops relaying once the user is removed from the organization" do
    subscribe organization_id: @organization.id
    count = transmissions.size
    @user.organization_memberships.where(organization: @organization).destroy_all

    subscription.send(:relay, online(@teammate).as_json)

    assert_equal count, transmissions.size
    assert_no_streams
  end

  test "turning presence off hides a connected user at once, and on shows them again" do
    subscribe organization_id: @organization.id

    assert_broadcast_on(@stream, offline(@user)) do
      @user.update!(presence_visible: false)
    end
    assert_not_includes Presence.online_user_ids(@organization), @user.id

    assert_broadcast_on(@stream, online(@user)) do
      @user.update!(presence_visible: true)
    end
  end

  test "changing presence while not connected broadcasts nothing" do
    assert_no_broadcasts(@stream) do
      @user.update!(presence_visible: false)
    end
  end

  # Custom statuses ride the presence stream, online or not
  test "subscribing sends everyone's unexpired status" do
    @teammate.update!(status_emoji: "🌴", status_text: "On vacation")
    @user.update!(status_emoji: "📅", status_text: "In a meeting", status_expires_at: 1.minute.ago)

    subscribe organization_id: @organization.id

    statuses = transmissions.last["statuses"].as_json
    assert_equal({ "emoji" => "🌴", "text" => "On vacation", "expires_at" => nil }, statuses[@teammate.id.to_s])
    assert_not statuses.key?(@user.id.to_s)
  end

  test "setting or clearing a status broadcasts it, connected or not" do
    expires_at = 1.hour.from_now.change(usec: 0)
    status = { emoji: "📅", text: "In a meeting", expires_at: expires_at.iso8601 }
    assert_broadcast_on(@stream, { type: "status", user_id: @user.id, status: status }) do
      @user.update!(status_emoji: "📅", status_text: "In a meeting", status_expires_at: expires_at)
    end

    assert_broadcast_on(@stream, { type: "status", user_id: @user.id, status: nil }) do
      @user.update!(status_emoji: nil, status_text: nil, status_expires_at: nil)
    end

    assert_no_broadcasts(@stream) { @user.update!(name: "Renamed") }
  end

  # A guest and the people they share no channel or DM with don't
  # hear about each other
  def guest_setup
    @organization.organization_memberships.find_by(user: @user).update!(role: "guest")
    @outsider = User.create!(name: "Outsider", email: "outsider@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization.organization_memberships.create!(user: @outsider, role: "member")
    @shared = @organization.channels.create!(name: "shared", kind: :private_channel)
    [ @user, @teammate ].each { |user| @shared.channel_memberships.create!(user: user) }
    @outsider.channel_memberships.where(channel: @user.channels).destroy_all
  end

  def status(user)
    { type: "status", user_id: user.id, status: user.custom_status }
  end

  test "a guest is told only about the people they share a channel with" do
    guest_setup
    @teammate.update!(status_text: "Here")
    @outsider.update!(status_text: "Elsewhere")
    Presence.connect(@organization.id, @teammate.id, "teammate-tab")
    Presence.connect(@organization.id, @outsider.id, "outsider-tab")

    subscribe organization_id: @organization.id

    assert_equal [ @user.id, @teammate.id ].sort, transmissions.last["user_ids"].sort
    assert_equal [ @teammate.id.to_s ], transmissions.last["statuses"].as_json.keys
  end

  test "a guest hears nothing about someone they share no channel with" do
    guest_setup
    subscribe organization_id: @organization.id
    count = transmissions.size

    subscription.send(:relay, online(@outsider).as_json)
    @outsider.update!(status_text: "Elsewhere")
    subscription.send(:relay, status(@outsider).as_json)
    assert_equal count, transmissions.size

    subscription.send(:relay, online(@teammate).as_json)
    assert_equal online(@teammate).as_json, transmissions.last
    @teammate.update!(status_text: "Here")
    subscription.send(:relay, status(@teammate).as_json)
    assert_equal status(@teammate).as_json, transmissions.last
  end

  test "a guest's presence and status reach only the people they share a channel with" do
    guest_setup
    @user.update!(status_text: "Visiting")
    Presence.connect(@organization.id, @user.id, "guest-tab")

    stub_connection current_user: @outsider
    subscribe organization_id: @organization.id
    assert_equal [ @outsider.id ], transmissions.last["user_ids"]
    assert_empty transmissions.last["statuses"]
    count = transmissions.size
    subscription.send(:relay, online(@user).as_json)
    subscription.send(:relay, status(@user).as_json)
    assert_equal count, transmissions.size
    unsubscribe

    stub_connection current_user: @teammate
    subscribe organization_id: @organization.id
    assert_includes transmissions.last["user_ids"], @user.id
    assert_includes transmissions.last["statuses"].as_json.keys, @user.id.to_s
    subscription.send(:relay, online(@user).as_json)
    assert_equal online(@user).as_json, transmissions.last
    subscription.send(:relay, status(@user).as_json)
    assert_equal status(@user).as_json, transmissions.last
  end

  test "a DM with a guest counts as sharing a channel" do
    guest_setup
    dm = @organization.channels.create!(kind: :dm)
    [ @user, @outsider ].each { |user| dm.channel_memberships.create!(user: user) }
    subscribe organization_id: @organization.id

    subscription.send(:relay, online(@outsider).as_json)

    assert_equal online(@outsider).as_json, transmissions.last
  end
end
