require "test_helper"

class SessionTest < ActiveSupport::TestCase
  include ActionCable::TestHelper

  setup do
    @user = users(:one)
    @session = @user.sessions.create!(
      user_agent: "Test Browser",
      ip_address: "127.0.0.1",
      last_seen_at: Time.current
    )
  end

  teardown do
    @session&.destroy
  end

  # ============================================
  # Session Expiry Tests
  # ============================================

  test "fresh session is not expired" do
    assert_not @session.expired?
  end

  test "session with nil last_seen_at is expired" do
    @session.update_column(:last_seen_at, nil)
    assert @session.expired?
  end

  test "session older than expiry duration is expired" do
    @session.update_column(:last_seen_at, (Session::SESSION_EXPIRY_DURATION + 1.day).ago)
    assert @session.expired?
  end

  test "session exactly at expiry duration boundary is expired" do
    @session.update_column(:last_seen_at, Session::SESSION_EXPIRY_DURATION.ago)
    assert @session.expired?
  end

  test "session just before expiry duration is not expired" do
    @session.update_column(:last_seen_at, (Session::SESSION_EXPIRY_DURATION - 1.minute).ago)
    assert_not @session.expired?
  end

  # ============================================
  # touch_last_seen! Tests
  # ============================================

  test "touch_last_seen! updates timestamp when older than 1 hour" do
    old_time = 2.hours.ago
    @session.update_column(:last_seen_at, old_time)

    @session.touch_last_seen!
    @session.reload

    assert @session.last_seen_at > old_time
    assert @session.last_seen_at > 1.minute.ago
  end

  test "touch_last_seen! does not update timestamp when recent" do
    recent_time = 30.minutes.ago
    @session.update_column(:last_seen_at, recent_time)

    @session.touch_last_seen!
    @session.reload

    assert_equal recent_time.to_i, @session.last_seen_at.to_i
  end

  test "touch_last_seen! updates timestamp when just over 1 hour old" do
    # The condition is `> 1.hour.ago`, so just over 1 hour should trigger update
    just_over_one_hour = 1.hour.ago - 1.second
    @session.update_column(:last_seen_at, just_over_one_hour)

    @session.touch_last_seen!
    @session.reload

    # Should update because it's older than 1 hour
    assert @session.last_seen_at > 1.minute.ago
  end

  test "touch_last_seen! updates timestamp when nil" do
    @session.update_column(:last_seen_at, nil)

    @session.touch_last_seen!
    @session.reload

    assert_not_nil @session.last_seen_at
    assert @session.last_seen_at > 1.minute.ago
  end

  # ============================================
  # Scope Tests
  # ============================================

  test "expired scope returns only expired sessions" do
    fresh_session = @user.sessions.create!(
      user_agent: "Fresh",
      ip_address: "127.0.0.1",
      last_seen_at: Time.current
    )
    expired_session = @user.sessions.create!(
      user_agent: "Expired",
      ip_address: "127.0.0.1",
      last_seen_at: 31.days.ago
    )

    expired_sessions = Session.expired

    assert_includes expired_sessions, expired_session
    assert_not_includes expired_sessions, fresh_session
    assert_not_includes expired_sessions, @session
  ensure
    fresh_session&.destroy
    expired_session&.destroy
  end

  test "active scope returns only active sessions" do
    fresh_session = @user.sessions.create!(
      user_agent: "Fresh",
      ip_address: "127.0.0.1",
      last_seen_at: Time.current
    )
    expired_session = @user.sessions.create!(
      user_agent: "Expired",
      ip_address: "127.0.0.1",
      last_seen_at: 31.days.ago
    )

    active_sessions = Session.active

    assert_includes active_sessions, fresh_session
    assert_includes active_sessions, @session
    assert_not_includes active_sessions, expired_session
  ensure
    fresh_session&.destroy
    expired_session&.destroy
  end

  # ============================================
  # cleanup_expired Tests
  # ============================================

  test "cleanup_expired deletes expired sessions" do
    expired_session1 = @user.sessions.create!(
      user_agent: "Expired1",
      ip_address: "127.0.0.1",
      last_seen_at: 31.days.ago
    )
    expired_session2 = @user.sessions.create!(
      user_agent: "Expired2",
      ip_address: "127.0.0.1",
      last_seen_at: 60.days.ago
    )

    initial_count = Session.count
    deleted_count = Session.cleanup_expired

    assert_equal 2, deleted_count
    assert_equal initial_count - 2, Session.count
    assert_nil Session.find_by(id: expired_session1.id)
    assert_nil Session.find_by(id: expired_session2.id)
  end

  test "cleanup_expired does not delete active sessions" do
    initial_count = Session.count

    deleted_count = Session.cleanup_expired

    assert_equal 0, deleted_count
    assert_equal initial_count, Session.count
    assert Session.exists?(@session.id)
  end

  test "cleanup_expired returns count of deleted sessions" do
    3.times do |i|
      @user.sessions.create!(
        user_agent: "Expired#{i}",
        ip_address: "127.0.0.1",
        last_seen_at: (31 + i).days.ago
      )
    end

    deleted_count = Session.cleanup_expired

    assert_equal 3, deleted_count
  end

  # ============================================
  # Association Tests
  # ============================================

  test "session belongs to user" do
    assert_equal @user, @session.user
  end

  test "deleting user deletes associated sessions" do
    user = User.create!(
      name: "Temp User",
      email: "temp-session-test@example.com",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    session = user.sessions.create!(
      user_agent: "Test",
      ip_address: "127.0.0.1",
      last_seen_at: Time.current
    )
    session_id = session.id

    user.destroy

    assert_nil Session.find_by(id: session_id)
  end

  # PCORE-277: the disconnect goes out on the cable connection's internal
  # channel, named after its identifiers' global ids, sorted
  def internal_channel(session)
    "action_cable/#{[ session.user, session ].map(&:to_gid_param).sort.join(":")}"
  end

  test "destroying a session disconnects its websocket" do
    channel = internal_channel(@session)
    @session.destroy!

    assert_broadcast_on(channel, type: "disconnect", reconnect: false)
    assert_broadcasts(channel, 1)
  end

  test "updating a session doesn't disconnect it" do
    channel = internal_channel(@session)
    @session.update!(last_seen_at: 2.hours.ago)

    assert_no_broadcasts(channel)
  end
end
