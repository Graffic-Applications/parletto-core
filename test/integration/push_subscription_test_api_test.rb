require "test_helper"
require "minitest/mock"
require "test_helpers/web_push_test_helper"

# PCORE-301: Settings → Notifications → "Send a test notification" pushes once
# to this device, through the push service, so its person can see Web Push
# work end to end. POST /api/v1/push_subscriptions/test with this browser's
# endpoint; only the current user's subscription in the current session.
class PushSubscriptionTestApiTest < ActionDispatch::IntegrationTest
  include WebPushTestHelper

  def setup
    @created_objects = []
    @user = create_user("push-test@example.com", "Push Tester")
    @other = create_user("push-test-other@example.com", "Push Other")
    @organization = create_organization("Push Test Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
  end

  def teardown
    WebPushKeys.reset!
  end

  # Logs in and subscribes a device in that session
  def log_in_with_device
    log_in_as @user
    subscribe_device(@user, session: @user.sessions.sole)
  end

  def send_test(endpoint, headers: {})
    post "/api/v1/push_subscriptions/test", params: { push_subscription: { endpoint: endpoint } },
      headers: headers, as: :json
  end

  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::PushSubscriptionsController.cache_store.stub(:increment,
      ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  test "sends one test notification to this device only" do
    device = log_in_with_device
    laptop = subscribe_device(@user)
    subscribe_device(@other)

    pushes = capture_pushes { send_test(device.endpoint) }

    assert_response :success
    assert_equal({}, response.parsed_body)
    assert_equal [ device.endpoint ], pushes.map(&:url)
    assert_equal({
      "title" => "Parletto",
      "body" => "Test notification from Push Test Org",
      "tag" => "test",
      "url" => "/user/settings/notifications"
    }, push_payload(pushes.sole))
    assert_equal "aes128gcm", pushes.sole.headers["Content-Encoding"]
    assert_not_nil device.reload.last_used_at
    assert_nil laptop.reload.last_used_at
  end

  test "a 404 or 410 from the push service unsubscribes the device" do
    [ 404, 410 ].each do |status|
      device = log_in_with_device

      capture_pushes(status: status) { send_test(device.endpoint) }

      assert_response :gone
      assert_equal "This device is no longer subscribed. Turn the switch off and on again.", response.parsed_body["error"]
      assert_not PushSubscription.exists?(device.id)
      delete "/logout"
    end
  end

  test "any other failure is a 502 with the status and nothing else" do
    device = log_in_with_device

    capture_pushes(status: 500) { send_test(device.endpoint) }

    assert_response :bad_gateway
    assert_equal({ "error" => "The push service refused the notification (500)." }, response.parsed_body)
    assert PushSubscription.exists?(device.id)

    SafeHttpFetcher.stub(:post, ->(*) { raise SafeHttpFetcher::Error, "connection refused to #{device.endpoint}" }) do
      send_test(device.endpoint)
    end
    assert_response :bad_gateway
    assert_equal({ "error" => "The push service couldn't be reached." }, response.parsed_body)
  end

  test "another user's endpoint, or another session's, is a 404 and sends nothing" do
    log_in_with_device
    theirs = subscribe_device(@other)
    my_laptop = subscribe_device(@user)

    pushes = capture_pushes do
      send_test(theirs.endpoint)
      assert_response :not_found
      send_test(my_laptop.endpoint)
      assert_response :not_found
      send_test("https://push.example.com/unknown")
      assert_response :not_found
    end

    assert_empty pushes
    assert PushSubscription.exists?(theirs.id)
    assert PushSubscription.exists?(my_laptop.id)
  end

  test "requires login, and a bot token is a 403" do
    device = subscribe_device(@user)
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Push test bot")
    bot.save!

    pushes = capture_pushes do
      send_test(device.endpoint)
      assert_response :unauthorized
      send_test(device.endpoint, headers: { "Authorization" => "Bearer #{bot.token}" })
      assert_response :forbidden
    end

    assert_empty pushes
  end

  test "the sixth test in a minute is rate limited" do
    device = log_in_with_device

    with_rate_limit_store do
      pushes = capture_pushes do
        5.times do
          send_test(device.endpoint)
          assert_response :success
        end
        send_test(device.endpoint)
      end

      assert_response :too_many_requests
      assert_equal({ "success" => false, "errors" => [ "Rate limit exceeded" ] }, response.parsed_body)
      assert_equal "60", response.headers["Retry-After"]
      assert_equal 5, pushes.size
    end
  end
end
