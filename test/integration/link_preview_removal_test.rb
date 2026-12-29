require "test_helper"

# Slack's × on a link preview: DELETE /api/v1/channels/:channel_id/messages/:id/link_preview,
# for the message's author (a bot's token on its own message too) and an
# organization owner. And the organization's "Show link previews"
# switch in Settings → Details.
class LinkPreviewRemovalTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("preview-removal-owner@example.com", "Preview Owner")
    @author = create_user("preview-removal-author@example.com", "Preview Author")
    @member = create_user("preview-removal-member@example.com", "Preview Member")
    @outsider = create_user("preview-removal-outsider@example.com", "Preview Outsider")
    @organization = create_organization("Preview Removal Org")
    [ @author, @member, @outsider ].each do |u|
      OrganizationMembership.create!(user: u, organization: @organization, role: "member")
    end

    @channel = Channel.create!(name: "preview-removal", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @author, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
    @message = @channel.messages.create!(user: @author, content: "<div>See https://example.com/post</div>")
    @message.create_link_preview!(url: "https://example.com/post", title: "A post", fetched_at: Time.current)
  end

  test "the author removes the preview, everyone in the channel is told, and the message isn't marked edited" do
    log_in_as @author
    broadcasts = []
    NotificationBroadcaster.stub(:deliver_to_users, ->(users:, payload:) { broadcasts << [ users.to_a, payload ] }) do
      delete preview_path, as: :json
    end

    assert_response :success
    body = response.parsed_body
    assert_nil body.dig("message", "link_preview")
    assert_equal false, body.dig("message", "edited")
    @message.reload
    assert_nil @message.link_preview
    assert_nil @message.edited_at
    assert_equal "https://example.com/post", @message.link_preview_removed_url

    users, payload = broadcasts.sole
    assert_equal "link_preview", payload[:type]
    assert_equal @message.id, payload[:message_id]
    assert_nil payload[:link_preview]
    assert_equal [ @user, @author, @member ].map(&:id).sort, users.map(&:id).sort
  end

  test "another member gets 403 and the preview stays" do
    log_in_as @member
    delete preview_path, as: :json

    assert_response :forbidden
    assert_equal [ "You can only remove the link preview from your own messages." ], response.parsed_body["errors"]
    assert @message.reload.link_preview
  end

  test "an organization owner removes it from someone else's message" do
    log_in_as @user
    delete preview_path, as: :json

    assert_response :success
    assert_nil @message.reload.link_preview
    assert_equal "https://example.com/post", @message.link_preview_removed_url
  end

  test "an owner removes it from an app's message, which its author can't" do
    @message.update_columns(app_name: "Deploys")
    log_in_as @author
    delete preview_path, as: :json
    assert_response :forbidden

    log_in_as @user
    delete preview_path, as: :json
    assert_response :success
    assert_nil @message.reload.link_preview
  end

  test "people's message JSON has link_preview_removed only once it is removed" do
    log_in_as @member
    assert_not listed_message.key?("link_preview_removed")

    @message.remove_link_preview!
    assert_equal true, listed_message["link_preview_removed"]
    assert_nil listed_message["link_preview"]
  end

  test "a bot removes the preview from its own message, not from anyone else's" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Preview bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    auth = { "Authorization" => "Bearer #{bot.token}" }
    own = @channel.messages.create!(user: bot.user, content: "<div>Build: https://example.com/build</div>")
    own.create_link_preview!(url: "https://example.com/build", title: "Build", fetched_at: Time.current)

    delete preview_path, headers: auth, as: :json
    assert_response :forbidden
    assert @message.reload.link_preview

    delete "/api/v1/channels/#{@channel.id}/messages/#{own.id}/link_preview", headers: auth, as: :json
    assert_response :success
    assert_equal true, response.parsed_body["success"]
    assert_nil own.reload.link_preview
    assert_equal "https://example.com/build", own.link_preview_removed_url
  end

  test "someone outside the channel gets 404" do
    log_in_as @outsider
    delete preview_path, as: :json

    assert_response :not_found
    assert @message.reload.link_preview
  end

  test "a message without a preview, or a deleted one, is 404" do
    log_in_as @author
    @message.link_preview.destroy!
    delete preview_path, as: :json
    assert_response :not_found

    @message.update_columns(deleted_at: Time.current)
    delete preview_path, as: :json
    assert_response :not_found
  end

  test "a later edit that keeps the link does not unfurl it again" do
    log_in_as @author
    delete preview_path, as: :json
    assert_response :success

    fetched = []
    LinkPreviewFetcher.stub(:fetch, ->(url) { fetched << url; { url: url, title: "Again" } }) do
      perform_enqueued_jobs(only: LinkPreviewJob) do
        patch message_path, params: { message: { content: "<div>Edited: https://example.com/post</div>" } }, as: :json
      end
    end

    assert_response :success
    assert_empty fetched
    assert_nil @message.reload.link_preview
  end

  test "an owner turns link previews off, which hides existing cards without deleting them" do
    log_in_as @user
    patch "/organizations/#{@organization.id}/settings/details",
      params: { organization: { link_previews_enabled: false } }, as: :json

    assert_response :success
    assert_not @organization.reload.link_previews_enabled?
    assert_equal false, response.parsed_body.dig("organization", "link_previews_enabled")

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    message_json = response.parsed_body["messages"].find { |m| m["id"] == @message.id }
    assert_nil message_json["link_preview"]
    assert @message.reload.link_preview, "kept, so turning previews back on shows it"
  end

  test "members see the switch in the organization's JSON" do
    @organization.update!(link_previews_enabled: false)
    log_in_as @member
    get "/api/v1/organizations", as: :json

    assert_response :success
    org = response.parsed_body["organizations"].find { |o| o["id"] == @organization.id }
    assert_equal false, org["link_previews_enabled"]
  end

  test "a member can't turn link previews off" do
    log_in_as @member
    patch "/organizations/#{@organization.id}/settings/details",
      params: { organization: { link_previews_enabled: false } }, as: :json

    assert_not_equal 200, response.status
    assert @organization.reload.link_previews_enabled?
  end

  private

  def listed_message
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].find { |m| m["id"] == @message.id }
  end

  def message_path
    "/api/v1/channels/#{@channel.id}/messages/#{@message.id}"
  end

  def preview_path
    "#{message_path}/link_preview"
  end
end
