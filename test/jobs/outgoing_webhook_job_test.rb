require "test_helper"

# No real network: SafeHttpFetcher.new is stubbed to return a fetcher whose
# DNS goes through a stub resolver and whose HTTP goes through fake
# connections that record each request and serve a canned response.
class OutgoingWebhookJobTest < ActiveSupport::TestCase
  include ActiveJob::TestHelper

  URL = "https://hooks.example.com/parletto".freeze

  class FakeResponse
    def initialize(code:, headers: {}, body: "")
      @code = code
      @headers = headers.transform_keys(&:downcase)
      @body = body
    end

    def code = @code.to_s
    def [](name) = @headers[name.downcase]

    def read_body
      yield @body unless @body.empty?
    end
  end

  class FakeConnection
    def initialize(requests, response, error)
      @requests = requests
      @response = response
      @error = error
    end

    def start
      raise @error if @error

      yield self
    end

    def request(request)
      @requests << request
      yield @response
    end
  end

  def setup
    @created_objects = []
    @user = create_user("outgoing-job-owner@example.com", "Owner")
    @member = create_user("outgoing-job-member@example.com", "Member Mo")
    @organization = create_organization("Outgoing Job Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("deploys")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @webhook = @organization.outgoing_webhooks.build(name: "Echo bot", url: URL, created_by: @user, channels: [ @channel ])
    @webhook.generate_token
    @webhook.save!

    @dns = { "hooks.example.com" => [ "93.184.216.34" ] }
    @requests = []
    @connections = []
    @response = FakeResponse.new(code: 200)
    @error = nil
  end

  def fake_fetcher
    SafeHttpFetcher.new(
      resolver: ->(host) { @dns.fetch(host) { raise "unexpected DNS lookup for #{host}" } },
      connection_factory: lambda { |uri, ip|
        @connections << [ uri.to_s, ip ]
        FakeConnection.new(@requests, @response, @error)
      },
      max_bytes: OutgoingWebhookJob::MAX_RESPONSE_BYTES,
      user_agent: OutgoingWebhookJob::USER_AGENT
    )
  end

  def with_fake_http(&block)
    SafeHttpFetcher.stub(:new, fake_fetcher, &block)
  end

  # Runs the job and its retry, if any
  def deliver(message, webhook: @webhook)
    with_fake_http do
      perform_enqueued_jobs(only: OutgoingWebhookJob) { OutgoingWebhookJob.perform_later(webhook, message) }
    end
  end

  def post_message(text, user: @member, channel: @channel)
    channel.messages.create!(user: user, content: "<div>#{text}</div>")
  end

  def json_response(json)
    FakeResponse.new(code: 200, headers: { "Content-Type" => "application/json" }, body: json.to_json)
  end

  def sent_form(index = 0)
    URI.decode_www_form(@requests[index].body).to_h
  end

  # --- Payload -----------------------------------------------------------------

  test "POSTs a Slack-format form with the webhook's token" do
    message = post_message("ship it")
    deliver(message)

    assert_equal 1, @requests.size
    request = @requests.first
    assert_equal "POST", request.method
    assert_equal "/parletto", request.path
    assert_equal "application/x-www-form-urlencoded", request["Content-Type"]
    assert_equal OutgoingWebhookJob::USER_AGENT, request["User-Agent"]
    assert_equal [ [ URL, "93.184.216.34" ] ], @connections

    form = sent_form
    assert_equal @webhook.token, form["token"]
    assert_equal @organization.id.to_s, form["team_id"]
    assert_equal "Outgoing Job Org", form["team_domain"]
    assert_equal @webhook.id.to_s, form["service_id"]
    assert_equal @channel.id.to_s, form["channel_id"]
    assert_equal "deploys", form["channel_name"]
    assert_equal @member.id.to_s, form["user_id"]
    assert_equal "Member Mo", form["user_name"]
    assert_equal "ship it", form["text"]
    assert_equal "", form["trigger_word"]
    assert_equal message.id.to_s, form["message_id"]
    assert_equal format("%.6f", message.created_at.to_f), form["timestamp"]
    assert_nil form["thread_ts"]

    @webhook.reload
    assert_equal 200, @webhook.last_status
    assert @webhook.last_delivered_at
    assert_nil @webhook.last_error
  end

  test "a thread reply carries its thread" do
    root = post_message("root")
    reply = @channel.messages.create!(user: @member, thread_root: root, content: "<div>in the thread</div>")
    deliver(reply)

    form = sent_form
    assert_equal "in the thread", form["text"]
    assert_equal root.id.to_s, form["thread_root_id"]
    assert_equal format("%.6f", root.created_at.to_f), form["thread_ts"]
  end

  test "with trigger words only messages starting with one are sent, with the word" do
    @webhook.update!(trigger_word_list: [ "!deploy" ])

    deliver(post_message("no trigger here"))
    assert_empty @requests

    deliver(post_message("!Deploy production"))
    assert_equal 1, @requests.size
    assert_equal "!deploy", sent_form["trigger_word"]
  end

  # --- Replies -----------------------------------------------------------------

  test "a text in the JSON response is posted back as the webhook's app message" do
    @response = json_response(text: "Deployed <b>v1</b>")
    message = post_message("deploy")

    assert_difference -> { @channel.messages.count }, 1 do
      deliver(message)
    end

    reply = @channel.messages.order(:id).last
    assert_equal "Echo bot", reply.app_name
    assert_equal @user, reply.user
    assert_nil reply.thread_root_id
    assert_includes reply.content.body.to_html, "Deployed &lt;b&gt;v1&lt;/b&gt;"
  end

  test "an empty, non-JSON or text-less response posts nothing" do
    [
      FakeResponse.new(code: 200),
      FakeResponse.new(code: 200, headers: { "Content-Type" => "text/plain" }, body: "ok"),
      json_response(ok: true),
      json_response(text: "   "),
      json_response([ "text" ])
    ].each do |response|
      @response = response
      message = post_message("hello")
      assert_no_difference -> { @channel.messages.count } do
        deliver(message)
      end
    end
  end

  # --- Loop prevention -------------------------------------------------------------

  test "the webhook's own reply and other app or bot messages are never sent" do
    @response = json_response(text: "pong")
    deliver(post_message("ping"))
    assert_equal 1, @requests.size

    own_reply = @channel.messages.order(:id).last
    assert own_reply.app_message?
    deliver(own_reply)

    incoming = IncomingWebhook.new(organization: @organization, channel: @channel, created_by: @user, name: "CI")
    incoming.generate_token
    incoming.save!
    deliver(incoming.post!("from CI"))

    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Poller")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    deliver(post_message("from a bot", user: bot.user))

    assert_equal 1, @requests.size
  end

  test "enqueue_for skips app messages, bots' messages and channels that aren't public" do
    private_channel = Channel.create!(name: "secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @member, channel: private_channel)
    # Made public when the webhook was created, private since
    OutgoingWebhookChannel.create!(outgoing_webhook: @webhook, channel: private_channel)

    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Poller")
    bot.save!
    bot.user.ensure_membership_in(@channel)

    assert_no_enqueued_jobs(only: OutgoingWebhookJob) do
      OutgoingWebhookJob.enqueue_for(@channel.messages.create!(user: @user, app_name: "CI", content: "<div>x</div>"))
      OutgoingWebhookJob.enqueue_for(post_message("bot", user: bot.user))
      OutgoingWebhookJob.enqueue_for(post_message("private", channel: private_channel))
    end

    assert_enqueued_with(job: OutgoingWebhookJob) do
      OutgoingWebhookJob.enqueue_for(post_message("person"))
    end
  end

  test "a channel made private after the webhook was created is no longer sent" do
    message = post_message("hello")
    @channel.update_columns(kind: Channel.kinds[:private_channel])
    deliver(message)
    assert_empty @requests
  end

  test "a disabled webhook sends nothing" do
    @webhook.update_columns(disabled_at: Time.current)
    deliver(post_message("hello"))
    assert_empty @requests
  end

  test "posting through MessageCreationService and ThreadReplyService enqueues a delivery" do
    root = assert_enqueued_with(job: OutgoingWebhookJob) do
      MessageCreationService.create(params: { content: "<div>hi</div>" }, user: @member, channel: @channel,
        organization: @organization)
    end
    assert root

    root_message = @channel.messages.order(:id).last
    assert_enqueued_with(job: OutgoingWebhookJob) do
      result = ThreadReplyService.create(message: Message.new(content: "<div>reply</div>"), user: @member,
        channel: @channel, root_message: root_message, organization: @organization)
      assert result.success
    end
  end

  test "posting still works when enqueueing fails" do
    OutgoingWebhook.stub(:for_channel, ->(_channel) { raise ActiveRecord::StatementInvalid, "boom" }) do
      message = MessageCreationService.create(params: { content: "<div>hi</div>" }, user: @member, channel: @channel,
        organization: @organization)
      assert message.persisted?
    end
  end

  # --- SSRF, timeouts and failures ---------------------------------------------------

  test "a host that resolves to a private address is refused without connecting" do
    @dns["hooks.example.com"] = [ "93.184.216.34", "10.0.0.7" ]
    deliver(post_message("hello"))

    assert_empty @connections
    @webhook.reload
    assert_match(/non-public address/, @webhook.last_error)
    assert_equal 1, @webhook.consecutive_failures
  end

  test "a redirect is not followed and counts as a failure" do
    @response = FakeResponse.new(code: 302, headers: { "Location" => "https://127.0.0.1/admin" })
    deliver(post_message("hello"))

    # The first try and the one retry, both to the checked address only
    assert_equal [ [ URL, "93.184.216.34" ] ] * 2, @connections
    @webhook.reload
    assert_equal 302, @webhook.last_status
    assert_equal "HTTP 302", @webhook.last_error
  end

  test "a timeout is retried once and then recorded" do
    @error = Net::ReadTimeout.new
    deliver(post_message("hello"))

    assert_equal 2, @connections.size
    @webhook.reload
    assert_match(/ReadTimeout/, @webhook.last_error)
    assert_nil @webhook.last_status
    assert @webhook.last_error_at
    assert_equal 1, @webhook.consecutive_failures
  end

  test "a failure that succeeds on the retry is not recorded" do
    attempts = 0
    flaky = SafeHttpFetcher.new(
      resolver: ->(_host) { [ "93.184.216.34" ] },
      connection_factory: lambda { |_uri, _ip|
        attempts += 1
        FakeConnection.new(@requests, attempts == 1 ? FakeResponse.new(code: 503) : FakeResponse.new(code: 200), nil)
      }
    )
    SafeHttpFetcher.stub(:new, flaky) do
      perform_enqueued_jobs(only: OutgoingWebhookJob) { OutgoingWebhookJob.perform_later(@webhook, post_message("hello")) }
    end

    assert_equal 2, attempts
    @webhook.reload
    assert_equal 200, @webhook.last_status
    assert_equal 0, @webhook.consecutive_failures
    assert_nil @webhook.last_error
  end

  test "repeated failures disable the webhook" do
    @webhook.update_columns(consecutive_failures: OutgoingWebhook::MAX_CONSECUTIVE_FAILURES - 1)
    @response = FakeResponse.new(code: 500)
    deliver(post_message("hello"))

    assert @webhook.reload.disabled?
    assert_equal 500, @webhook.last_status
  end

  test "the connection uses short timeouts and no proxy" do
    http = SafeHttpFetcher.new.build_connection(URI(URL), "93.184.216.34")
    assert_operator http.open_timeout, :<=, 5
    assert_operator http.read_timeout, :<=, 5
    assert_equal 0, http.max_retries
    assert_not http.proxy?
    assert_equal 5, SafeHttpFetcher::POST_TIMEOUT
  end

  # --- Slash commands ----------------------------------------------------------

  def run_command(name = "deploy", text = "prod", channel: @channel)
    bot = Bot.find_by(organization: @organization, name: "Deploybot") ||
      Bot.build_for(organization: @organization, created_by: @user, name: "Deploybot").tap(&:save!)
    bot.user.ensure_membership_in(channel)
    bot.commands.find_or_create_by!(name: name)
    CommandInvocation.create!(bot: bot, user: @member, channel: channel, name: name, text: text)
  end

  # Enqueues like the controller does, then runs the jobs and their retries
  def deliver_command(invocation)
    with_fake_http do
      perform_enqueued_jobs(only: OutgoingWebhookJob) { OutgoingWebhookJob.enqueue_for_command(invocation) }
    end
  end

  test "a slash command run is sent to a webhook with /name among its trigger words" do
    @webhook.update!(trigger_word_list: [ "!deploy", "/Deploy" ])
    invocation = run_command("deploy", "prod")
    deliver_command(invocation)

    assert_equal 1, @requests.size
    form = sent_form
    assert_equal @webhook.token, form["token"]
    assert_equal @organization.id.to_s, form["team_id"]
    assert_equal @webhook.id.to_s, form["service_id"]
    assert_equal @channel.id.to_s, form["channel_id"]
    assert_equal "deploys", form["channel_name"]
    assert_equal @member.id.to_s, form["user_id"]
    assert_equal "Member Mo", form["user_name"]
    assert_equal "/deploy prod", form["text"]
    assert_equal "/deploy", form["trigger_word"]
    assert_equal "/deploy", form["command"]
    assert_equal invocation.id.to_s, form["command_invocation_id"]
    assert_equal format("%.6f", invocation.created_at.to_f), form["timestamp"]
    assert_nil form["message_id"]
    assert_equal 200, @webhook.reload.last_status
  end

  test "a command is sent from any public channel, not just the webhook's" do
    @webhook.update!(trigger_word_list: [ "/deploy" ])
    other = create_channel("elsewhere")
    deliver_command(run_command("deploy", "", channel: other))

    assert_equal 1, @requests.size
    assert_equal other.id.to_s, sent_form["channel_id"]
    assert_equal "/deploy", sent_form["text"]
  end

  test "a command is not sent to webhooks without it, disabled ones or other organizations'" do
    @webhook.update!(trigger_word_list: [ "/deploy" ])
    no_words = @organization.outgoing_webhooks.build(name: "All", url: URL, created_by: @user, channels: [ @channel ])
    no_words.generate_token
    no_words.save!
    other_word = @organization.outgoing_webhooks.build(name: "Other", url: URL, created_by: @user, channels: [ @channel ],
      trigger_word_list: [ "/deployer", "deploy" ])
    other_word.generate_token
    other_word.save!
    disabled = @organization.outgoing_webhooks.build(name: "Off", url: URL, created_by: @user, channels: [ @channel ],
      trigger_word_list: [ "/deploy" ], disabled_at: Time.current)
    disabled.generate_token
    disabled.save!

    deliver_command(run_command("deploy"))

    assert_equal 1, @requests.size
    assert_equal @webhook.id.to_s, sent_form["service_id"]
  end

  test "a command run in a private channel or DM is never sent" do
    @webhook.update!(trigger_word_list: [ "/deploy" ])
    secret = create_channel("secret")
    secret.update!(kind: :private_channel)

    deliver_command(run_command("deploy", "prod", channel: secret))
    assert_empty @requests

    # Nor when the channel went private after the job was enqueued
    invocation = run_command("deploy")
    with_fake_http do
      OutgoingWebhookJob.enqueue_for_command(invocation)
      @channel.update!(kind: :private_channel)
      perform_enqueued_jobs(only: OutgoingWebhookJob)
    end
    assert_empty @requests
  end

  test "a command's reply is posted back and failures count as for messages" do
    @webhook.update!(trigger_word_list: [ "/deploy" ])
    @response = json_response(text: "Deploying prod")
    assert_difference -> { @channel.messages.count }, 1 do
      deliver_command(run_command("deploy"))
    end
    assert_equal "Echo bot", @channel.messages.order(:id).last.app_name

    @webhook.update_columns(consecutive_failures: OutgoingWebhook::MAX_CONSECUTIVE_FAILURES - 1)
    @response = FakeResponse.new(code: 500)
    deliver_command(run_command("deploy"))

    assert_equal 3, @requests.size # one delivery, then a failure and its retry
    assert @webhook.reload.disabled?
    assert_equal 500, @webhook.last_status

    deliver_command(run_command("deploy"))
    assert_equal 3, @requests.size
  end

  test "a webhook deleted before its job runs is skipped" do
    message = post_message("hello")
    with_fake_http do
      OutgoingWebhookJob.perform_later(@webhook, message)
      @webhook.destroy!
      perform_enqueued_jobs(only: OutgoingWebhookJob)
    end
    assert_empty @requests
  end

  # --- Document comments -------------------------------------------------------

  BASE_URL = "https://chat.example.com".freeze

  def document
    @document ||= ChannelDocument.create_for!(channel: @channel, user: @user, title: "Launch plan",
      body: "<div>We ship the beta in May.</div>")
  end

  def comment_on_document(body, author: @member, thread: nil)
    thread ||= DocumentCommentThread.create!(channel_document: document, author: author, quoted_text: "the beta",
      start_offset: 8, end_offset: 16)
    thread.comments.create!(author: author, body: body)
  end

  # Enqueues like the controller does, then runs the jobs and their retries
  def deliver_comment(comment)
    with_fake_http do
      perform_enqueued_jobs(only: OutgoingWebhookJob) do
        OutgoingWebhookJob.enqueue_for_document_comment(comment, base_url: BASE_URL)
      end
    end
  end

  test "a new comment and a reply are sent as their events to a webhook that chose them" do
    @webhook.update!(trigger_word_list: %w[document.comment.created document.comment.replied])
    comment = comment_on_document("Is May realistic?")
    deliver_comment(comment)
    reply = comment_on_document("Yes", author: @user, thread: comment.thread)
    deliver_comment(reply)

    assert_equal 2, @requests.size
    thread = comment.thread
    url = "#{BASE_URL}/organizations/#{@organization.id}/channels/#{@channel.id}" \
      "?tab=docs&doc=#{document.id}&comment=#{thread.id}#comment-#{thread.id}"
    assert_equal({
      "token" => @webhook.token,
      "team_id" => @organization.id.to_s,
      "team_domain" => "Outgoing Job Org",
      "service_id" => @webhook.id.to_s,
      "channel_name" => "deploys",
      "trigger_word" => "document.comment.created",
      "event" => "document.comment.created",
      "document_id" => document.id.to_s,
      "document_title" => "Launch plan",
      "channel_id" => @channel.id.to_s,
      "thread_id" => thread.id.to_s,
      "comment_id" => comment.id.to_s,
      "quoted_text" => "the beta",
      "text" => "Is May realistic?",
      "url" => url,
      "created_at" => comment.created_at.iso8601(6),
      "author[id]" => @member.id.to_s,
      "author[name]" => "Member Mo"
    }, sent_form(0))
    assert_equal "application/x-www-form-urlencoded", @requests.first["Content-Type"]

    replied = sent_form(1)
    assert_equal [ "document.comment.replied", "document.comment.replied", reply.id.to_s, "Yes", @user.id.to_s, "Owner", url ],
      replied.values_at("event", "trigger_word", "comment_id", "text", "author[id]", "author[name]", "url")
    # Rack reads author[...] as a hash, as a receiver's framework would
    assert_equal({ "id" => @user.id.to_s, "name" => "Owner" }, Rack::Utils.parse_nested_query(@requests[1].body)["author"])
    assert_equal 200, @webhook.reload.last_status
  end

  test "each comment event goes only to webhooks that chose it, for their own public channels" do
    @webhook.update!(trigger_word_list: %w[document.comment.replied])
    deliver_comment(comment_on_document("New thread"))
    assert_empty @requests

    other_channel = create_channel("elsewhere")
    elsewhere = @organization.outgoing_webhooks.build(name: "Elsewhere", url: URL, created_by: @user,
      channels: [ other_channel ], trigger_word_list: %w[document.comment.created])
    elsewhere.generate_token
    elsewhere.save!
    @webhook.update!(trigger_word_list: %w[Document.Comment.Created])
    deliver_comment(comment_on_document("Another thread"))
    assert_equal [ @webhook.id.to_s ], @requests.map { |request| URI.decode_www_form(request.body).to_h["service_id"] }
  end

  test "comments by bots, in a channel made private, or to a disabled webhook are never sent" do
    @webhook.update!(trigger_word_list: %w[document.comment.created])
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Doc bot").tap(&:save!)
    deliver_comment(comment_on_document("From a bot", author: bot.user))
    assert_empty @requests

    @webhook.update_columns(disabled_at: Time.current)
    deliver_comment(comment_on_document("Disabled"))
    assert_empty @requests

    @webhook.enable!
    comment = comment_on_document("Private now")
    @channel.update_columns(kind: Channel.kinds[:private_channel])
    with_fake_http { perform_enqueued_jobs(only: OutgoingWebhookJob) { OutgoingWebhookJob.perform_later(@webhook, comment, BASE_URL) } }
    assert_empty @requests
  end

  test "a comment event's JSON response is never posted back to the channel" do
    @webhook.update!(trigger_word_list: %w[document.comment.created])
    @response = json_response(text: "Thanks!")

    assert_no_difference -> { @channel.messages.count } do
      deliver_comment(comment_on_document("Is May realistic?"))
    end
    assert_equal 1, @requests.size
  end

  test "a comment event is not a message trigger word match" do
    @webhook.update!(trigger_word_list: %w[document.comment.created])
    deliver(post_message("hello"))
    assert_empty @requests
  end
end
