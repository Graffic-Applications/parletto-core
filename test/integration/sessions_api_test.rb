require "test_helper"
require "minitest/mock"

# PCORE-273: /api/v1/sessions lists the current user's active sessions and
# signs out one or all of the others. Only ever the user's own.
class SessionsApiTest < ActionDispatch::IntegrationTest
  FIREFOX_ON_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0".freeze

  def setup
    @created_objects = []
    @user = create_user("sessions-api-me@example.com", "Sessions Me")
    @other = create_user("sessions-api-other@example.com", "Sessions Other")
  end

  # Another browser signed in as the user, with its own cookie jar
  def other_browser(user = @user, user_agent: FIREFOX_ON_LINUX)
    open_session do |browser|
      browser.post session_path, params: { session: { email: user.email, password: "parletto-demo-42" } },
        headers: { "User-Agent" => user_agent }
    end
  end

  def sessions_json
    get "/api/v1/sessions", as: :json
    assert_response :success
    response.parsed_body["sessions"]
  end

  def current_session_id
    sessions_json.find { |s| s["current"] }["id"]
  end

  # PCORE-277: records the session ids whose websockets were disconnected
  def spy_on_cable_disconnects
    disconnected = []
    remote_connections = ActionCable.server.remote_connections
    spy = Object.new
    spy.define_singleton_method(:where) do |current_user:, current_session:|
      remote = remote_connections.where(current_user: current_user, current_session: current_session)
      remote.define_singleton_method(:disconnect) { |**| disconnected << current_session.id }
      remote
    end
    ActionCable.server.stub(:remote_connections, spy) { yield }
    disconnected
  end

  test "requires login" do
    get "/api/v1/sessions", as: :json
    assert_response :unauthorized
    delete "/api/v1/sessions", as: :json
    assert_response :unauthorized
  end

  test "lists only the user's own active sessions, newest last seen first, with the current one flagged" do
    other_browser
    other_browser(@other)
    expired = @user.sessions.create!(user_agent: "Old", ip_address: "10.0.0.9", last_seen_at: 31.days.ago)
    log_in_as @user
    older = @user.sessions.create!(user_agent: "Older", ip_address: "10.0.0.8", last_seen_at: 3.hours.ago)

    listed = sessions_json
    assert_equal 3, listed.size
    assert_equal @user.sessions.active.order(last_seen_at: :desc, id: :desc).pluck(:id), listed.map { |s| s["id"] }
    assert_equal older.id, listed.last["id"]
    assert_not_includes listed.map { |s| s["id"] }, expired.id
    assert_empty listed.map { |s| s["id"] } & @other.sessions.pluck(:id)

    current = listed.select { |s| s["current"] }
    assert_equal 1, current.size
    firefox = listed.find { |s| s["user_agent"] == FIREFOX_ON_LINUX }
    assert_not firefox["current"]
    assert_equal "127.0.0.1", firefox["ip_address"]
    assert_equal %w[created_at current id ip_address last_seen_at user_agent], firefox.keys.sort
  end

  test "signs out another session, and its cookie no longer authenticates" do
    browser = other_browser
    browser.get "/api/v1/users/current", as: :json
    browser.assert_response :success

    log_in_as @user
    firefox_id = sessions_json.find { |s| !s["current"] }["id"]
    delete "/api/v1/sessions/#{firefox_id}", as: :json
    assert_response :success
    assert_not Session.exists?(firefox_id)

    browser.get "/api/v1/users/current", as: :json
    browser.assert_response :unauthorized
    browser.get "/user/settings/about"
    browser.assert_redirected_to new_session_path

    # This browser is still signed in
    assert_equal 1, sessions_json.size
  end

  test "the current session can't be signed out from the list" do
    log_in_as @user
    id = current_session_id
    delete "/api/v1/sessions/#{id}", as: :json
    assert_response :unprocessable_entity
    assert_equal [ "Use Logout to sign out of this device." ], response.parsed_body["errors"]
    assert Session.exists?(id)
  end

  test "another user's session, or an expired one, is a 404" do
    other_browser(@other)
    expired = @user.sessions.create!(user_agent: "Old", ip_address: "10.0.0.9", last_seen_at: 31.days.ago)
    log_in_as @user

    delete "/api/v1/sessions/#{@other.sessions.first.id}", as: :json
    assert_response :not_found
    assert_equal 1, @other.sessions.count
    delete "/api/v1/sessions/#{expired.id}", as: :json
    assert_response :not_found
  end

  test "signing out all others keeps the current session and nobody else's" do
    browsers = [ other_browser, other_browser ]
    other_browser(@other)
    @user.sessions.create!(user_agent: "Old", ip_address: "10.0.0.9", last_seen_at: 31.days.ago)
    log_in_as @user
    id = current_session_id

    delete "/api/v1/sessions", as: :json
    assert_response :success
    assert_equal 3, response.parsed_body["signed_out"]
    assert_equal [ id ], @user.sessions.pluck(:id)
    assert_equal 1, @other.sessions.count

    browsers.each do |browser|
      browser.get "/api/v1/users/current", as: :json
      browser.assert_response :unauthorized
    end
    get "/api/v1/users/current", as: :json
    assert_response :success
  end

  test "bots can't use these endpoints" do
    organization = create_organization("Sessions Api Org")
    bot = Bot.build_for(organization: organization, created_by: @user, name: "CI bot")
    bot.save!
    auth = { "Authorization" => "Bearer #{bot.token}" }

    get "/api/v1/sessions", headers: auth, as: :json
    assert_response :forbidden
    delete "/api/v1/sessions", headers: auth, as: :json
    assert_response :forbidden
    delete "/api/v1/sessions/1", headers: auth, as: :json
    assert_response :forbidden
  end

  test "signing out a session disconnects that session's websocket only" do
    other_browser
    log_in_as @user
    current_id = current_session_id
    firefox = @user.sessions.find_by!(user_agent: FIREFOX_ON_LINUX)

    disconnected = spy_on_cable_disconnects { delete "/api/v1/sessions/#{firefox.id}", as: :json }
    assert_response :success
    assert_equal [ firefox.id ], disconnected
    assert_not_includes disconnected, current_id
  end

  test "the current session's websocket is never disconnected from the list" do
    log_in_as @user
    id = current_session_id

    disconnected = spy_on_cable_disconnects { delete "/api/v1/sessions/#{id}", as: :json }
    assert_response :unprocessable_entity
    assert_empty disconnected
  end

  test "signing out all others disconnects their websockets, not this one's or anyone else's" do
    other_browser
    other_browser
    other_browser(@other)
    log_in_as @user
    current_id = current_session_id
    others = @user.sessions.where.not(id: current_id).pluck(:id)

    disconnected = spy_on_cable_disconnects { delete "/api/v1/sessions", as: :json }
    assert_response :success
    assert_equal others.sort, disconnected.sort
  end

  test "a password change disconnects the other sessions' websockets, not this one's" do
    other_browser
    log_in_as @user
    current_id = current_session_id
    firefox = @user.sessions.find_by!(user_agent: FIREFOX_ON_LINUX)

    disconnected = spy_on_cable_disconnects do
      patch "/api/v1/users/current",
        params: { current_password: "parletto-demo-42", password: "new-secret-1", password_confirmation: "new-secret-1" }, as: :json
    end
    assert_response :success
    assert_equal [ firefox.id ], disconnected
    assert Session.exists?(current_id)
  end
end
