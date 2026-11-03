require "test_helper"

class OutgoingWebhookTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("outgoing-model-owner@example.com", "Owner")
    @organization = create_organization("Outgoing Model Org")
    @channel = create_channel("deploys")
  end

  def build_webhook(**attributes)
    webhook = @organization.outgoing_webhooks.build(
      { name: "Echo", url: "https://hooks.example.com/parletto", created_by: @user, channels: [ @channel ] }.merge(attributes)
    )
    webhook.generate_token
    webhook
  end

  test "is valid with a name, an https URL, a public channel and a token" do
    webhook = build_webhook
    assert webhook.valid?, webhook.errors.full_messages.to_sentence
    assert_operator webhook.token.length, :>=, 30
  end

  test "stores the token encrypted" do
    webhook = build_webhook
    webhook.save!

    stored = OutgoingWebhook.connection.select_value("SELECT token FROM outgoing_webhooks WHERE id = #{webhook.id}")
    assert_not_includes stored, webhook.token
    assert_equal webhook.token, OutgoingWebhook.find(webhook.id).token
  end

  test "needs an https URL on the default port without credentials" do
    [
      "http://hooks.example.com/x", "ftp://hooks.example.com/x", "hooks.example.com/x", "not a url",
      "https://hooks.example.com:8443/x", "https://user:secret@hooks.example.com/x", ""
    ].each do |url|
      assert_not build_webhook(url: url).valid?, "#{url.inspect} should be refused"
    end
  end

  test "refuses URLs that point at private or loopback addresses" do
    %w[
      https://127.0.0.1/x https://10.0.0.5/x https://192.168.1.1/x https://169.254.169.254/latest
      https://[::1]/x https://[fd00::1]/x https://localhost/x https://api.localhost/x
    ].each do |url|
      webhook = build_webhook(url: url)
      assert_not webhook.valid?, "#{url} should be refused"
      assert_includes webhook.errors[:url], "can't point at a private address"
    end
  end

  test "needs at least one channel, public and active, of its organization" do
    assert_not build_webhook(channels: []).valid?

    private_channel = Channel.create!(name: "secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << private_channel
    assert_not build_webhook(channels: [ private_channel ]).valid?

    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
    @created_objects << dm
    assert_not build_webhook(channels: [ dm ]).valid?

    archived = create_channel("old")
    archived.update!(archived_at: Time.current)
    assert_not build_webhook(channels: [ archived ]).valid?

    other_org = Organization.create!(name: "Elsewhere")
    @created_objects << other_org
    elsewhere = Channel.create!(name: "theirs", organization: other_org, created_by: @user)
    @created_objects << elsewhere
    assert_not build_webhook(channels: [ elsewhere ]).valid?
  end

  test "trigger words come from a list or a comma-separated string" do
    webhook = build_webhook
    webhook.trigger_word_list = " deploy , Deploy,  status bot ,,"
    assert_equal [ "deploy", "status bot" ], webhook.trigger_word_list

    webhook.trigger_word_list = []
    assert_nil webhook.trigger_words

    webhook.trigger_word_list = (1..11).map { |i| "w#{i}" }
    assert_not webhook.valid?
  end

  test "trigger_word_for matches the start of the text, ignoring case" do
    webhook = build_webhook
    assert_equal "", webhook.trigger_word_for("anything at all")

    webhook.trigger_word_list = [ "!deploy", "status" ]
    assert_equal "!deploy", webhook.trigger_word_for("  !Deploy production")
    assert_equal "status", webhook.trigger_word_for("status?")
    assert_nil webhook.trigger_word_for("please !deploy")
  end

  test "record_failure! disables it after too many failures in a row, record_success! resets the count" do
    webhook = build_webhook
    webhook.save!

    (OutgoingWebhook::MAX_CONSECUTIVE_FAILURES - 1).times { webhook.record_failure!("HTTP 500", status: 500) }
    assert_not webhook.reload.disabled?
    assert_equal 500, webhook.last_status
    assert_equal "HTTP 500", webhook.last_error
    assert webhook.last_error_at

    webhook.record_success!(200)
    assert_equal 0, webhook.reload.consecutive_failures

    OutgoingWebhook::MAX_CONSECUTIVE_FAILURES.times { webhook.record_failure!("Timed out") }
    assert webhook.reload.disabled?
    assert_not_includes OutgoingWebhook.for_channel(@channel), webhook

    webhook.enable!
    assert_not webhook.reload.disabled?
    assert_equal 0, webhook.consecutive_failures
    assert_includes OutgoingWebhook.for_channel(@channel), webhook
  end

  test "destroying a channel takes it off its webhooks" do
    webhook = build_webhook
    webhook.save!

    assert_difference "OutgoingWebhookChannel.count", -1 do
      @channel.destroy!
    end
    assert OutgoingWebhook.exists?(webhook.id)
  end
end
