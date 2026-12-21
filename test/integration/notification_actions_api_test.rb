require "test_helper"
require "minitest/mock"

# The Android app's Reply and Mark as read on a message notification
# (PCORE-693). The app makes these requests itself, with the web view's
# session cookie and the CSRF token from GET /api/v1/csrf_token, naming the
# notification's organization in X-Parletto-Organization-Id:
#
# - Reply: POST channels/:id/messages, or messages/:root/replies for a
#   thread, with an Idempotency-Key so a retry doesn't post twice
# - Mark as read: POST channels/:id/mark_read up to the message, or
#   messages/:root/mark_read for a thread
class NotificationActionsApiTest < ActionDispatch::IntegrationTest
  ORG_HEADER = "X-Parletto-Organization-Id".freeze

  setup do
    @created_objects = []
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new
    @user = create_user("actions-user@example.com", "Ana Reader")
    @organization = create_organization("Actions Org")
    @other = create_user("actions-other@example.com", "Ben Writer")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("launch")
    @membership = ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    @messages = (1..3).map do |i|
      travel_to((4 - i).minutes.ago) { Message.create!(user: @other, channel: @channel, content: "<div>Message #{i}</div>") }
    end
    @membership.update!(last_read_at: 10.minutes.ago, unread_count: 3)
  end

  teardown do
    Rails.cache = @cache
  end

  def headers(organization = @organization, key: nil)
    { ORG_HEADER => organization.id.to_s, "Idempotency-Key" => key }.compact
  end

  def mark_read(message, channel: @channel, organization: @organization)
    post "/api/v1/channels/#{channel.id}/mark_read", params: { message_id: message.id },
      headers: headers(organization), as: :json
  end

  def reply(channel, text, key:, root: nil, organization: @organization)
    path = root ? "/api/v1/channels/#{channel.id}/messages/#{root.id}/replies" : "/api/v1/channels/#{channel.id}/messages"
    post path, params: { message: { content: "<div>#{text}</div>" } }, headers: headers(organization, key: key), as: :json
  end

  # Forgery protection is off in tests; these turn it on as in production
  def with_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    yield
  ensure
    ActionController::Base.allow_forgery_protection = false
  end

  test "the CSRF token is for a signed-in caller only, and lets its POST through" do
    get "/api/v1/csrf_token", as: :json
    assert_response :unauthorized

    log_in_as @user
    with_forgery_protection do
      get "/api/v1/csrf_token", as: :json
      assert_response :success
      token = response.parsed_body.fetch("token")

      mark_read(@messages[2])
      assert_response :unprocessable_entity, "without the token the write is refused"
      assert_equal 3, @membership.reload.unread_count

      post "/api/v1/channels/#{@channel.id}/mark_read", params: { message_id: @messages[2].id },
        headers: headers.merge("X-CSRF-Token" => token), as: :json
      assert_response :no_content
      assert_equal 0, @membership.reload.unread_count
    end
  end

  # The browser's service worker (public/service-worker.js, PCORE-696) makes
  # these requests as they are here: same origin, so with the Origin header
  # and the session cookie, and the token from csrf_token
  test "the service worker's Mark as read on a thread push reads the thread, with forgery protection on" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>root</div>")
    reply = Message.create!(user: @other, channel: @channel, content: "<div>re</div>", thread_root: root)
    participation = ThreadParticipation.find_or_create_by!(user: @user, root_message: root)
    participation.update!(unread_count: 1)
    origin = "http://www.example.com"

    log_in_as @user
    broadcasts = []
    with_forgery_protection do
      get "/api/v1/csrf_token", headers: { "Accept" => "application/json" }
      assert_response :success
      token = response.parsed_body.fetch("token")

      path = "/api/v1/channels/#{@channel.id}/messages/#{root.id}/mark_read"
      post path, params: "{}", headers: headers.merge("Origin" => origin, "Accept" => "application/json", "Content-Type" => "application/json")
      assert_response :unprocessable_entity, "without the token the write is refused"
      assert_equal 1, participation.reload.unread_count

      NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
        post path, params: "{}", headers: headers.merge(
          "Origin" => origin, "Accept" => "application/json", "Content-Type" => "application/json", "X-CSRF-Token" => token
        )
      end
    end

    assert_response :success
    assert_equal 0, participation.reload.unread_count
    read = broadcasts.find { |b| b[:payload][:type] == "notifications_read" }
    assert read, "the thread's notifications close on every device"
    assert_equal root.id, read[:payload][:root_message_id]
    assert_equal reply.channel_id, read[:payload][:channel_id]
  end

  test "a bot token gets no CSRF token" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Actions Bot")
    bot.save!
    get "/api/v1/csrf_token", headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :forbidden
  end

  test "mark as read up to the newest message reads the channel and tells every device" do
    log_in_as @user
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      mark_read(@messages[2])
    end

    assert_response :no_content
    @membership.reload
    assert_equal 0, @membership.unread_count
    assert_operator @membership.last_read_at, :>=, @messages[2].created_at
    assert_equal [ "unread_counts", "notifications_read" ], broadcasts.map { |b| b[:payload][:type] }
    assert broadcasts.all? { |b| b[:user] == @user }
    assert_equal @channel.id, broadcasts.last[:payload][:channel_id]
  end

  test "mark as read up to an older message leaves the later ones unread, and never moves back" do
    log_in_as @user
    mark_read(@messages[0])
    assert_response :no_content
    @membership.reload
    assert_equal 2, @membership.unread_count
    assert_equal @messages[0].created_at.to_i, @membership.last_read_at.to_i

    # Tapped twice: nothing changes, nothing is sent
    NotificationBroadcaster.stub(:deliver, ->(**) { flunk "nothing to tell" }) { mark_read(@messages[0]) }
    assert_response :no_content
    assert_equal 2, @membership.reload.unread_count

    mark_read(@messages[2])
    read_at = @membership.reload.last_read_at
    assert_equal 0, @membership.unread_count

    # A late Mark as read on an older notification doesn't bring anything back
    mark_read(@messages[1])
    assert_response :no_content
    assert_equal 0, @membership.reload.unread_count
    assert_equal read_at.to_i, @membership.last_read_at.to_i
  end

  test "mark as read is a 404 for a channel the user isn't in, another channel's message or another organization's channel" do
    ops_channel = create_channel("private-ops")
    ops_channel.update!(kind: :private_channel)
    ChannelMembership.create!(user: @other, channel: ops_channel)
    hidden = Message.create!(user: @other, channel: ops_channel, content: "<div>ops</div>")

    elsewhere = create_user("actions-elsewhere@example.com", "Cy Elsewhere")
    other_org = Organization.create!(name: "Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: elsewhere, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "foreign", organization: other_org, created_by: elsewhere)
    ChannelMembership.create!(user: elsewhere, channel: foreign)
    foreign_message = Message.create!(user: elsewhere, channel: foreign, content: "<div>theirs</div>")

    log_in_as @user
    mark_read(hidden, channel: ops_channel)
    assert_response :not_found

    mark_read(hidden, channel: @channel)
    assert_response :not_found

    # Naming the other organization doesn't get the user in: it is ignored
    [ @organization, other_org ].each do |organization|
      mark_read(foreign_message, channel: foreign, organization: organization)
      assert_response :not_found
    end
    assert_equal 3, @membership.reload.unread_count
    assert_nil foreign.channel_memberships.find_by(user: @user)
  end

  test "a thread's Mark as read in another organization than the session's reads it there" do
    second_org = Organization.create!(name: "Second Org")
    @created_objects << second_org
    OrganizationMembership.create!(user: @user, organization: second_org, role: "member")
    OrganizationMembership.create!(user: @other, organization: second_org, role: "member")
    channel = Channel.create!(name: "second", organization: second_org, created_by: @other)
    [ @user, @other ].each { |user| ChannelMembership.create!(user: user, channel: channel) }
    root = Message.create!(user: @user, channel: channel, content: "<div>root</div>")
    reply = Message.create!(user: @other, channel: channel, content: "<div>re</div>", thread_root: root)
    participation = ThreadParticipation.find_or_create_by!(user: @user, root_message: root)
    participation.update!(unread_count: 1)

    log_in_as @user
    assert_not_equal second_org.id, session[:current_organization_id]
    post "/api/v1/channels/#{channel.id}/messages/#{reply.id}/mark_read", headers: headers(second_org), as: :json
    assert_response :success
    assert_equal 0, participation.reload.unread_count

    # Twice is fine
    post "/api/v1/channels/#{channel.id}/messages/#{reply.id}/mark_read", headers: headers(second_org), as: :json
    assert_response :success
    assert_equal 0, participation.reload.unread_count
  end

  test "a reply sent twice with the same key posts once and answers the same" do
    log_in_as @user
    assert_difference -> { @channel.messages.count }, 1 do
      reply(@channel, "On it", key: "notification-reply-1")
      assert_response :success
      first = response.parsed_body

      reply(@channel, "On it", key: "notification-reply-1")
      assert_response :success
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first, response.parsed_body
    end
    assert_equal @user, @channel.messages.last.user

    # Another reply is another key
    assert_difference -> { @channel.messages.count }, 1 do
      reply(@channel, "On it", key: "notification-reply-2")
    end
  end

  test "keys are per person: another person's same key posts their own" do
    log_in_as @user
    reply(@channel, "Mine", key: "same-key")
    delete "/logout"

    log_in_as @other
    assert_difference -> { @channel.messages.count }, 1 do
      reply(@channel, "Mine", key: "same-key")
      assert_response :success
    end
    assert_nil response.headers["Idempotent-Replayed"]
    assert_equal @other, @channel.messages.last.user
  end

  test "a reply to a thread notification goes into the thread, once" do
    root = @messages[0]
    log_in_as @user
    assert_difference -> { Message.where(thread_root_id: root.id).count }, 1 do
      2.times do
        reply(@channel, "In the thread", key: "thread-reply-1", root: @messages[0])
        assert_response :success
      end
    end
    assert_equal root.id, response.parsed_body["root_message_id"]
  end

  test "a reply into someone else's DM, a private channel or another organization is a 404 and posts nothing" do
    third = create_user("actions-third@example.com", "Di Third")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    dm = Channel.find_or_create_dm([ @other.id, third.id ], @organization)
    other_org = Organization.create!(name: "Foreign Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: third, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "foreign", organization: other_org, created_by: third)
    ChannelMembership.create!(user: third, channel: foreign)
    foreign_root = Message.create!(user: third, channel: foreign, content: "<div>theirs</div>")

    log_in_as @user
    assert_no_difference -> { Message.count } do
      reply(dm, "Sneaky", key: "dm-1")
      assert_response :not_found
      reply(foreign, "Sneaky", key: "foreign-1", organization: other_org)
      assert_response :not_found
      reply(foreign, "Sneaky", key: "foreign-2", root: foreign_root, organization: other_org)
      assert_response :not_found
    end
  end

  # With no organization left the API answers 422 "no organization"; with
  # another one left, the channel is a 404 there
  test "someone removed from the organization can neither reply nor mark read" do
    log_in_as @user
    OrganizationMembership.where(user: @user, organization: @organization).delete_all

    assert_no_difference -> { Message.count } do
      reply(@channel, "Still here?", key: "removed-1")
    end
    assert_includes [ 403, 404, 422 ], response.status
    mark_read(@messages[2])
    assert_includes [ 403, 404, 422 ], response.status
    assert_equal 3, @membership.reload.unread_count
  end
end
