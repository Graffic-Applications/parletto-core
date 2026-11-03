require "test_helper"

# PCORE-272: owners manage outgoing webhooks through /api/v1/outgoing_webhooks
class OutgoingWebhooksTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("outgoing-owner@example.com", "Outgoing Owner")
    @member = create_user("outgoing-member@example.com", "Outgoing Member")
    @guest = create_user("outgoing-guest@example.com", "Outgoing Guest")
    @organization = create_organization("Outgoing Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @channel = create_channel("deploys")
    @other_channel = create_channel("alerts")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @user, channel: @other_channel)
    ChannelMembership.create!(user: @member, channel: @channel)
    ChannelMembership.create!(user: @guest, channel: @channel)
  end

  def create_params(**overrides)
    { outgoing_webhook: {
      name: "Echo bot", url: "https://hooks.example.com/parletto",
      channel_ids: [ @channel.id, @other_channel.id ], trigger_words: "!deploy, status"
    }.merge(overrides) }
  end

  def create_webhook
    webhook = @organization.outgoing_webhooks.build(name: "Existing", url: "https://hooks.example.com/x",
      created_by: @user, channels: [ @channel ])
    webhook.generate_token
    webhook.save!
    webhook
  end

  test "an owner creates an outgoing webhook and gets its token once" do
    log_in_as @user

    assert_difference "OutgoingWebhook.count", 1 do
      assert_difference -> { @organization.audit_events.where(action: "outgoing_webhook_created").count }, 1 do
        post "/api/v1/outgoing_webhooks", params: create_params, as: :json
      end
    end

    assert_response :created
    body = response.parsed_body["outgoing_webhook"]
    webhook = OutgoingWebhook.find(body["id"])
    assert_equal webhook.token, body["token"]
    assert_equal "Echo bot", body["name"]
    assert_equal "https://hooks.example.com/parletto", body["url"]
    assert_equal [ "alerts", "deploys" ], body["channels"].map { |channel| channel["name"] }
    assert_equal [ "!deploy", "status" ], body["trigger_words"]
    assert_nil body["disabled_at"]
    assert_equal({ "name" => "Echo bot" }, @organization.audit_events.find_by(action: "outgoing_webhook_created").metadata)

    get "/api/v1/outgoing_webhooks", as: :json
    assert_response :success
    listed = response.parsed_body["outgoing_webhooks"]
    assert_equal [ webhook.id ], listed.map { |item| item["id"] }
    assert_not listed.first.key?("token")
  end

  test "the list shows the last delivery status and errors" do
    webhook = create_webhook
    webhook.record_failure!("HTTP 500", status: 500)
    log_in_as @user

    get "/api/v1/outgoing_webhooks", as: :json
    item = response.parsed_body["outgoing_webhooks"].first
    assert_equal 500, item["last_status"]
    assert_equal "HTTP 500", item["last_error"]
    assert item["last_error_at"]
    assert_equal 1, item["consecutive_failures"]
  end

  test "create refuses private channels, DMs, channels the owner isn't in and bad URLs" do
    private_channel = Channel.create!(name: "secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @user, channel: private_channel)
    not_joined = create_channel("not-joined")
    log_in_as @user

    assert_no_difference "OutgoingWebhook.count" do
      [ [ private_channel.id ], [ not_joined.id ], [ @channel.id, 999_999 ], [] ].each do |channel_ids|
        post "/api/v1/outgoing_webhooks", params: create_params(channel_ids: channel_ids), as: :json
        assert_response :unprocessable_entity
      end

      post "/api/v1/outgoing_webhooks", params: create_params(url: "http://hooks.example.com/x"), as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Url must be an https URL"

      post "/api/v1/outgoing_webhooks", params: create_params(url: "https://169.254.169.254/latest"), as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Url can't point at a private address"
    end
  end

  test "an owner deletes a webhook, which is logged" do
    webhook = create_webhook
    log_in_as @user

    assert_difference -> { @organization.audit_events.where(action: "outgoing_webhook_deleted").count }, 1 do
      delete "/api/v1/outgoing_webhooks/#{webhook.id}", as: :json
    end
    assert_response :success
    assert_not OutgoingWebhook.exists?(webhook.id)
    assert_equal 0, OutgoingWebhookChannel.where(outgoing_webhook_id: webhook.id).count

    get "/api/v1/audit_events", as: :json
    event = response.parsed_body["audit_events"].find { |item| item["action"] == "outgoing_webhook_deleted" }
    assert_equal "Existing", event["target"]["name"]
  end

  test "an owner enables a webhook disabled by failures" do
    webhook = create_webhook
    webhook.update_columns(disabled_at: Time.current, consecutive_failures: 10)
    log_in_as @user

    post "/api/v1/outgoing_webhooks/#{webhook.id}/enable", as: :json
    assert_response :success
    assert_nil response.parsed_body["outgoing_webhook"]["disabled_at"]
    assert_not webhook.reload.disabled?
  end

  test "members and guests can't list, create, enable or delete webhooks" do
    webhook = create_webhook

    [ @member, @guest ].each do |user|
      log_in_as user

      get "/api/v1/outgoing_webhooks", as: :json
      assert_response :forbidden

      assert_no_difference "OutgoingWebhook.count" do
        post "/api/v1/outgoing_webhooks", params: create_params(channel_ids: [ @channel.id ]), as: :json
      end
      assert_response :forbidden

      post "/api/v1/outgoing_webhooks/#{webhook.id}/enable", as: :json
      assert_response :forbidden

      delete "/api/v1/outgoing_webhooks/#{webhook.id}", as: :json
      assert_response :forbidden
      assert OutgoingWebhook.exists?(webhook.id)

      delete "/logout"
    end
  end

  test "another organization's webhook is not found" do
    other_owner = create_user("outgoing-other@example.com", "Other Owner")
    other_org = Organization.create!(name: "Other Outgoing Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    webhook = create_webhook
    log_in_as other_owner

    delete "/api/v1/outgoing_webhooks/#{webhook.id}", as: :json
    assert_response :not_found
    assert OutgoingWebhook.exists?(webhook.id)
  end

  test "deleting the creator's account deletes their webhooks" do
    webhook = create_webhook
    # Not the sole owner, so the account can go
    @organization.organization_memberships.find_by!(user: @member).update!(role: "owner")
    @user.anonymize!

    assert_not OutgoingWebhook.exists?(webhook.id)
  end
end
