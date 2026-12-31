require "test_helper"
require "test_helpers/web_push_test_helper"
require "test_helpers/native_push_test_helper"
require "test_helpers/notification_schedule_test_helper"

# WebPushJob's native pushes: the iOS and Android apps get a new message by
# the same rules as Web Push (who, and only with the app not in the
# foreground), through APNs and FCM stubbed at their HTTP connection.
class WebPushJobNativeTest < ActiveSupport::TestCase
  include ActiveJob::TestHelper
  include WebPushTestHelper
  include NativePushTestHelper
  include NotificationScheduleTestHelper

  setup do
    # Presence lives in the cache, which is a null store in tests
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new
    NativePush.reset!

    @created_objects = []
    @user = create_user("native-author@example.com", "Pat Author")
    @organization = create_organization("Native Push Org")
    @channel = create_channel("launch")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("native-ana@example.com", "Ana Member")
    @ben = member("native-ben@example.com", "Ben Member")
    ChannelMembership.where(channel: @channel, user: [ @ana, @ben ]).update_all(notification_level: "mentions")
    @ana_phone = register_native_device(@ana, platform: "ios")
    @ben_phone = register_native_device(@ben, platform: "android")
    register_native_device(@user, platform: "ios")
  end

  teardown do
    Rails.cache = @cache
    NativePush.reset!
  end

  test "an @mention reaches the mentioned member's iPhone through APNs" do
    requests = deliver { post("<div>#{chip('@Ana Member')} can you review?</div>") }

    request = requests.sole
    assert_equal "ios", request.platform
    assert_equal "/3/device/#{@ana_phone.token}", request.path
    message = @channel.messages.last
    url = "/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{message.id}"
    assert_equal({
      "aps" => {
        "alert" => { "title" => "Pat Author mentioned you in launch", "body" => "@Ana Member can you review?" },
        "sound" => "default",
        "thread-id" => "mention-#{message.id}",
        "badge" => 1
      },
      "url" => url,
      "tag" => "mention-#{message.id}"
    }, request.json)
    assert_equal "com.parletto.app", request.headers["apns-topic"]
    assert_equal "alert", request.headers["apns-push-type"]
    assert_equal "mention-#{message.id}", request.headers["apns-collapse-id"]
    assert_match(/\Abearer [\w-]+\.[\w-]+\.[\w-]+\z/, request.headers["authorization"])
    assert @ana_phone.reload.last_used_at
  end

  test "previews off, the iPhone's alert names who and where, not the text (PCORE-976)" do
    @ana.update!(notification_previews: false)

    requests = deliver { post("<div>#{chip('@Ana Member')} the code is 0451</div>") }

    assert_equal({ "title" => "Pat Author mentioned you in launch", "body" => "New message from Pat Author in #launch" },
      requests.sole.json.dig("aps", "alert"))
    assert_no_match(/0451/, requests.sole.body.to_s)
  end

  test "a thread reply reaches the root's author on Android through FCM, linking to the thread" do
    root = post("<div>Root</div>", user: @ben)

    requests = deliver { reply(root, "<div>An answer</div>") }

    request = requests.sole
    assert_equal "android", request.platform
    assert_equal "/v1/projects/parletto-test/messages:send", request.path
    assert_equal "Bearer #{FCM_ACCESS_TOKEN}", request.headers["Authorization"]
    message = request.json.fetch("message")
    assert_equal @ben_phone.token, message["token"]
    assert_equal({ "title" => "launch", "body" => "Pat Author: An answer" }, message["notification"])
    reply_message = Message.where(thread_root_id: root.id).last
    assert_equal({
      "url" => "/organizations/#{@organization.id}/channels/#{@channel.id}/threads/#{root.id}?message=#{reply_message.id}",
      "tag" => "thread-#{root.id}"
    }, message["data"])
    assert_equal "HIGH", message.dig("android", "priority")
    assert_equal "messages", message.dig("android", "notification", "channel_id")
    assert_equal "thread-#{root.id}", message.dig("android", "notification", "tag")
  end

  test "an app that shows its own Reply and Mark as read gets a data-only message with the ids they need" do
    @ben_phone.update!(actions: true)
    root = post("<div>Root</div>", user: @ben)

    requests = deliver { reply(root, "<div>An answer</div>") }

    message = requests.sole.json.fetch("message")
    reply_message = Message.where(thread_root_id: root.id).last
    assert_equal({
      "title" => "launch",
      "body" => "Pat Author: An answer",
      "url" => "/organizations/#{@organization.id}/channels/#{@channel.id}/threads/#{root.id}?message=#{reply_message.id}",
      "tag" => "thread-#{root.id}",
      "badge" => "0",
      "organization_id" => @organization.id.to_s,
      "channel_id" => @channel.id.to_s,
      "message_id" => reply_message.id.to_s,
      "thread_root_id" => root.id.to_s
    }, message["data"])
    assert_nil message["notification"], "Android would show it itself, without the actions"
    assert_equal({ "priority" => "HIGH", "ttl" => "86400s" }, message["android"])
  end

  test "the badge is the recipient's unread total, as in the tab title" do
    other = create_channel("other")
    ChannelMembership.create!(user: @ana, channel: other, unread_count: 4)

    requests = deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    assert_equal 5, requests.sole.json.dig("aps", "badge")
  end

  test "the app in the foreground gets nothing; in the background it gets the push" do
    Presence.connect(@organization.id, @ana.id, "ana-app", visible: true)
    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    Presence.connect(@organization.id, @ana.id, "ana-app", visible: false)
    assert_equal [ @ana_phone.token ], deliver { post("<div>#{chip('@Ana Member')} again</div>") }.map(&:token)
  end

  test "the app gets nothing outside the notification schedule, and the push inside it" do
    schedule_notifications(@ana, now_inside: false)
    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    schedule_notifications(@ana, now_inside: true)
    assert_equal [ @ana_phone.token ], deliver { post("<div>#{chip('@Ana Member')} again</div>") }.map(&:token)
  end

  test "members on Only mentions get nothing for a plain message, those on All messages do" do
    assert_empty deliver { post("<div>Plain</div>") }

    ChannelMembership.where(channel: @channel, user: @ben).update_all(notification_level: "all")
    assert_equal [ @ben_phone.token ], deliver { post("<div>Plain again</div>") }.map(&:token)
  end

  test "a member with both a browser and the app gets both, on one connection per provider" do
    browser = subscribe_device(@ana)
    tablet = register_native_device(@ana, platform: "ios")
    connects = 0
    native = nil

    pushes = capture_pushes do
      native = capture_native_pushes do
        NativePush.provider("ios").singleton_class.prepend(Module.new { define_method(:connect) { connects += 1; super() } })
        clear_enqueued_jobs
        post("<div>#{chip('@Ana Member')} hi</div>")
        perform_enqueued_jobs(only: WebPushJob)
      end
    end

    assert_equal [ browser.endpoint ], pushes.map(&:url)
    assert_equal [ @ana_phone.token, tablet.token ].sort, native.map(&:token).sort
    assert_equal 1, connects
  end

  test "an invalid token is deleted; others stay" do
    tablet = register_native_device(@ana, platform: "ios")
    statuses = {
      @ana_phone.token => [ 410, { reason: "Unregistered" }.to_json ],
      tablet.token => [ 400, { reason: "BadDeviceToken" }.to_json ],
      @ben_phone.token => [ 404, { error: { status: "NOT_FOUND", details: [ { errorCode: "UNREGISTERED" } ] } }.to_json ]
    }

    deliver(status: ->(request) { statuses.fetch(request.token) }) { post("<div>@channel hi</div>") }

    assert_not NativePushDevice.exists?(@ana_phone.id)
    assert_not NativePushDevice.exists?(tablet.id)
    assert_not NativePushDevice.exists?(@ben_phone.id)
  end

  test "any other refusal keeps the device and the others still get theirs" do
    statuses = {
      @ana_phone.token => [ 400, { reason: "PayloadTooLarge" }.to_json ],
      @ben_phone.token => [ 400, { error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload" } }.to_json ]
    }
    tablet = register_native_device(@ana, platform: "ios")
    statuses[tablet.token] = 200

    requests = deliver(status: ->(request) { statuses.fetch(request.token) }) { post("<div>@channel hi</div>") }

    assert_equal 3, requests.size
    assert NativePushDevice.exists?(@ana_phone.id)
    assert NativePushDevice.exists?(@ben_phone.id)
    assert tablet.reload.last_used_at
  end

  test "an unreachable provider is logged, and the job doesn't fail" do
    requests = deliver(status: nil) { post("<div>@channel hi</div>") }

    assert_equal 2, requests.size
    assert NativePushDevice.exists?(@ana_phone.id)
  end

  test "a device whose session is gone or expired gets nothing and is deleted" do
    @ana_phone.session.update_column(:last_seen_at, 31.days.ago)
    @ben_phone.update_column(:session_id, nil)

    assert_empty deliver { post("<div>@channel hi</div>") }
    assert_not NativePushDevice.exists?(@ana_phone.id)
    assert_not NativePushDevice.exists?(@ben_phone.id)
  end

  test "without keys nothing is sent, nothing fails and the devices are kept" do
    clear_enqueued_jobs
    pushes = capture_pushes do
      post("<div>@channel hi</div>")
      perform_enqueued_jobs(only: WebPushJob)
    end

    assert_equal [], NativePush.platforms
    assert_empty pushes
    assert NativePushDevice.exists?(@ana_phone.id)
    assert NativePushDevice.exists?(@ben_phone.id)
    assert_nil @ana_phone.reload.last_used_at
  end

  test "only the platform with keys is sent to" do
    requests = deliver(platforms: %w[android]) { post("<div>@channel hi</div>") }

    assert_equal [ @ben_phone.token ], requests.map(&:token)
    assert NativePushDevice.exists?(@ana_phone.id)
  end

  test "each message logs one line: the devices delivered to and the recipients skipped as active" do
    Presence.connect(@organization.id, @ana.id, "ana-app", visible: true)

    lines = capture_push_summaries { deliver { post("<div>@channel hi</div>") } }

    message = @channel.messages.last
    assert_equal [
      "WebPushJob: message #{message.id} native delivered=[#{@ben_phone.id}] failed=[] gone=[] " \
      "web delivered=[] failed=[] gone=[] skipped_active=[#{@ana.id}]"
    ], lines
  end

  test "the line has ids only, never the content, tokens or emails" do
    line = capture_push_summaries { deliver { post("<div>@channel secret plans</div>") } }.sole

    [ "secret plans", @ana_phone.token, @ben_phone.token, @ana.email, @ben.email ].each do |text|
      assert_not_includes line, text
    end
  end

  test "the line lists failures with the provider's status, and tokens it called invalid as gone" do
    statuses = {
      @ana_phone.token => [ 410, { reason: "Unregistered" }.to_json ],
      @ben_phone.token => [ 500, "" ]
    }

    line = capture_push_summaries do
      deliver(status: ->(request) { statuses.fetch(request.token) }) { post("<div>@channel hi</div>") }
    end.sole

    assert_includes line, "native delivered=[] failed=[#{@ben_phone.id}:500] gone=[#{@ana_phone.id}]"
  end

  test "an unreachable provider is a failure without a status in the line" do
    line = capture_push_summaries { deliver(status: nil) { post("<div>#{chip('@Ana Member')} hi</div>") } }.sole

    assert_includes line, "native delivered=[] failed=[#{@ana_phone.id}:error] gone=[]"
  end

  private

  def deliver(status: 200, platforms: %w[ios android])
    clear_enqueued_jobs
    capture_native_pushes(status: status, platforms: platforms) do
      yield
      perform_enqueued_jobs(only: WebPushJob)
    end
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    ChannelMembership.create!(user: user, channel: @channel)
    user
  end

  def post(content, channel: @channel, user: @user)
    MessageCreationService.create(params: { content: content }, user: user, channel: channel, organization: @organization)
  end

  def reply(root, content, user: @user)
    ThreadReplyService.create(message: Message.new(content: content), user: user, channel: root.channel,
      root_message: root, organization: @organization)
  end

  def chip(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
