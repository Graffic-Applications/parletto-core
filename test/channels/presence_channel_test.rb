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

  test "a heartbeat after expiry brings the user back online" do
    freeze_time
    subscribe organization_id: @organization.id
    travel Presence::TTL + 1.second

    assert_broadcast_on(@stream, online(@user)) do
      perform :heartbeat
    end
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

  # PCORE-213: custom statuses ride the presence stream, online or not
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
end
