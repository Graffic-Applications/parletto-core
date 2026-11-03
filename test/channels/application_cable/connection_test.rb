require "test_helper"

# PCORE-277: the websocket is identified by the session cookie, so a
# signed-out session can't reconnect and can be disconnected by itself.
class ApplicationCable::ConnectionTest < ActionCable::Connection::TestCase
  setup do
    @user = users(:one)
    @session = @user.sessions.create!(user_agent: "Test", ip_address: "127.0.0.1", last_seen_at: Time.current)
  end

  test "connects with an active session as its user and session" do
    cookies.signed[:session_id] = @session.id
    connect

    assert_equal @user, connection.current_user
    assert_equal @session, connection.current_session
  end

  test "rejects a signed-out session" do
    cookies.signed[:session_id] = @session.id
    @session.destroy!

    assert_reject_connection { connect }
  end

  test "rejects an expired session" do
    @session.update_column(:last_seen_at, 31.days.ago)
    cookies.signed[:session_id] = @session.id

    assert_reject_connection { connect }
  end

  test "rejects a connection without a session cookie" do
    assert_reject_connection { connect }
  end
end
