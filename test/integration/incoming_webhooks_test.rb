require "test_helper"
require "minitest/mock"

# PCORE-229: owners manage incoming webhooks through /api/v1/incoming_webhooks;
# scripts post to POST /hooks/:token with no session.
class IncomingWebhooksTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("hooks-owner@example.com", "Hooks Owner")
    @member = create_user("hooks-member@example.com", "Hooks Member")
    @organization = create_organization("Hooks Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("deploys")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @webhook = IncomingWebhook.new(organization: @organization, channel: @channel, created_by: @user, name: "Deploy bot")
    @token = @webhook.generate_token
    @webhook.save!
  end

  def hook_path(token = @token)
    "/hooks/#{token}"
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    IncomingWebhooksController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  # --- Managing -----------------------------------------------------------------

  test "an owner creates a webhook and gets its URL once" do
    log_in_as @user

    assert_difference "IncomingWebhook.count", 1 do
      post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "CI", channel_id: @channel.id } }, as: :json
    end

    assert_response :created
    body = response.parsed_body["incoming_webhook"]
    assert_equal "CI", body["name"]
    assert_equal @channel.id, body["channel"]["id"]
    token = body["url"][%r{/hooks/(.+)\z}, 1]
    assert token.present?
    webhook = IncomingWebhook.find(body["id"])
    assert_equal IncomingWebhook.digest(token), webhook.token_digest
    assert_not_includes webhook.attributes.values.map(&:to_s), token

    get "/api/v1/incoming_webhooks", as: :json
    assert_response :success
    assert_equal [ "Deploy bot", "CI" ], response.parsed_body["incoming_webhooks"].map { |w| w["name"] }
    assert_not_includes response.body, token
    assert_not_includes response.body, webhook.token_digest
    assert_nil response.parsed_body["incoming_webhooks"].last["url"]
  end

  test "a webhook needs a name and a channel the owner is in" do
    log_in_as @user
    other = create_channel("not-joined")
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)

    assert_no_difference "IncomingWebhook.count" do
      post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: " ", channel_id: @channel.id } }, as: :json
      assert_response :unprocessable_entity
      [ other, dm ].each do |channel|
        post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "X", channel_id: channel.id } }, as: :json
        assert_response :unprocessable_entity
      end
    end
  end

  test "an owner revokes a webhook and its URL stops working at once" do
    log_in_as @user

    delete "/api/v1/incoming_webhooks/#{@webhook.id}", as: :json
    assert_response :success
    assert_not IncomingWebhook.exists?(@webhook.id)

    assert_no_difference "Message.count" do
      post hook_path, params: { text: "after revoke" }, as: :json
    end
    assert_response :not_found
  end

  test "members can't list, create or revoke webhooks" do
    log_in_as @member

    get "/api/v1/incoming_webhooks", as: :json
    assert_response :forbidden
    assert_no_difference "IncomingWebhook.count" do
      post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "X", channel_id: @channel.id } }, as: :json
      assert_response :forbidden
      delete "/api/v1/incoming_webhooks/#{@webhook.id}", as: :json
      assert_response :forbidden
    end
  end

  test "an owner of another organization can't see or revoke them" do
    stranger = create_user("hooks-stranger@example.com", "Hooks Stranger")
    other_org = Organization.create!(name: "Other Hooks Org")
    OrganizationMembership.create!(user: stranger, organization: other_org, role: "owner")
    log_in_as stranger

    get "/api/v1/incoming_webhooks", as: :json
    assert_equal [], response.parsed_body["incoming_webhooks"]
    delete "/api/v1/incoming_webhooks/#{@webhook.id}", as: :json
    assert_response :not_found
    post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "X", channel_id: @channel.id } }, as: :json
    assert_response :unprocessable_entity
    assert IncomingWebhook.exists?(@webhook.id)
  end

  test "the settings page is for owners only" do
    log_in_as @member
    get "/organizations/#{@organization.id}/settings/integrations"
    assert_response :redirect

    log_in_as @user
    get "/organizations/#{@organization.id}/settings/integrations"
    assert_response :success
  end

  # --- Posting ------------------------------------------------------------------

  test "posting text adds a plain-text app message, bumps unread counts and is searchable" do
    assert_difference "Message.count", 1 do
      post hook_path, params: { text: "Deployed <b>v1.2</b> @channel\nall green" }, as: :json
    end

    assert_response :created
    message = Message.find(response.parsed_body["message_id"])
    assert_equal @channel, message.channel
    assert_equal "Deploy bot", message.app_name
    assert message.app_message?
    assert_includes message.content.to_s, "Deployed &lt;b&gt;v1.2&lt;/b&gt; @channel<br>all green"
    assert_empty message.mentions
    # The creator isn't the author, so it's unread for them too
    assert_equal 1, @user.channel_memberships.find_by(channel: @channel).unread_count
    assert_equal 1, @member.channel_memberships.find_by(channel: @channel).unread_count
    assert_not_nil @webhook.reload.last_used_at

    json = MessagePresenter.present(message, organization: @organization, viewer: @member)
    assert_nil json[:user_id]
    assert_nil json[:user]
    assert_equal({ name: "Deploy bot" }, json[:app])

    assert_includes Message.search("v1.2", user: @member, organization: @organization), message
    assert_includes Message.search("", user: @member, organization: @organization, author_prefix: "deploy"), message
    assert_not_includes Message.search("", user: @member, organization: @organization, author_prefix: "hooks"), message
  end

  test "it broadcasts the message to the channel as nobody's own" do
    payloads = []
    NotificationBroadcaster.stub(:deliver, ->(user:, payload:) { payloads << [ user, payload ] }) do
      post hook_path, params: { text: "Build passed" }, as: :json
    end

    assert_response :created
    messages = payloads.select { |_, p| p[:message] }
    assert_equal [ "new_message" ], messages.map { |_, p| p[:type] }.uniq
    assert_includes messages.map(&:first), @user
    assert_equal "Deploy bot", messages.first.last[:sender_name]
  end

  test "the webhook's creator can't edit its messages" do
    post hook_path, params: { text: "Build passed" }, as: :json
    message = Message.find(response.parsed_body["message_id"])
    log_in_as @user

    patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: "changed" } }, as: :json

    assert_response :forbidden
    assert_includes message.reload.plain_text, "Build passed"
  end

  test "a form-encoded text works too" do
    post hook_path, params: { text: "from a form" }
    assert_response :created
  end

  test "unknown tokens are not found" do
    assert_no_difference "Message.count" do
      post hook_path("nope"), params: { text: "hi" }, as: :json
      assert_response :not_found
      post hook_path(@webhook.token_digest), params: { text: "hi" }, as: :json
      assert_response :not_found
    end
  end

  test "an archived or deleted channel is not found" do
    @channel.update!(archived_at: Time.current)
    post hook_path, params: { text: "hi" }, as: :json
    assert_response :not_found

    @channel.update!(archived_at: nil, deleted_at: Time.current)
    assert_not IncomingWebhook.exists?(@webhook.id)
    post hook_path, params: { text: "hi" }, as: :json
    assert_response :not_found
  end

  test "deleting the organization removes its webhooks" do
    @organization.destroy!
    assert_not IncomingWebhook.exists?(@webhook.id)
  end

  test "deleting the creator's account removes their webhooks" do
    @member.organization_memberships.update_all(role: "owner")
    @user.anonymize!
    assert_not IncomingWebhook.exists?(@webhook.id)
  end

  test "blank, missing or oversize text is rejected" do
    assert_no_difference "Message.count" do
      post hook_path, params: { text: "  " }, as: :json
      assert_response :unprocessable_entity
      post hook_path, params: { message: "hi" }, as: :json
      assert_response :unprocessable_entity
      post hook_path, params: { text: "a" * (ApplicationConstants::MAX_MESSAGE_LENGTH + 1) }, as: :json
      assert_response :unprocessable_entity
      post hook_path, params: { text: "a" * 20_000 }, as: :json
      assert_response :content_too_large
    end
  end

  test "posting is rate limited per webhook" do
    other = IncomingWebhook.new(organization: @organization, channel: @channel, created_by: @user, name: "Other")
    other_token = other.generate_token
    other.save!

    with_rate_limit_store do
      30.times { post hook_path, params: { text: "ping" }, as: :json }
      assert_response :created

      assert_no_difference "Message.count" do
        post hook_path, params: { text: "one too many" }, as: :json
      end
      assert_response :too_many_requests

      post hook_path(other_token), params: { text: "other hook" }, as: :json
      assert_response :created
    end
  end

  test "the token stays out of the log" do
    io = StringIO.new
    logger = ActiveSupport::Logger.new(io)
    Rails.logger.broadcast_to(logger)
    begin
      post hook_path, params: { text: "quiet" }, as: :json
    ensure
      Rails.logger.stop_broadcasting_to(logger)
    end

    assert_response :created
    assert_includes io.string, "/hooks/[FILTERED]"
    assert_not_includes io.string, @token
  end
end
