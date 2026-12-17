require "test_helper"

# Message unfurls (PCORE-668): a message whose first link is a link to
# another message carries only that link (message_unfurl_url), and each
# viewer fetches the card from GET /api/v1/channels/:channel_id/messages/:id/unfurl
# under their own access.
class MessageUnfurlTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("unfurl-owner@example.com", "Una Owner")
    @member = create_user("unfurl-member@example.com", "Mo Member")
    @outsider = create_user("unfurl-outsider@example.com", "Otto Outsider")
    @guest = create_user("unfurl-guest@example.com", "Gil Guest")
    @organization = create_organization("Unfurl Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")

    @private = Channel.create!(name: "unfurl-private", kind: :private_channel, organization: @organization, created_by: @user)
    [ @user, @member ].each { |u| ChannelMembership.create!(user: u, channel: @private) }
    @target = @private.messages.create!(user: @member, content: "<div>Line one<br>Line two @here</div>")

    @public = Channel.create!(name: "unfurl-public", kind: :public_channel, organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @public)
    @public_target = @public.messages.create!(user: @user, content: "<div>Out in the open</div>")
  end

  def unfurl_path(message)
    "/api/v1/channels/#{message.channel_id}/messages/#{message.id}/unfurl"
  end

  def link_to(message)
    "https://app.example.com/organizations/#{@organization.id}/channels/#{message.channel_id}?message=#{message.id}"
  end

  test "a member of the channel gets the card" do
    reply = @private.messages.create!(user: @user, content: "<div>In the thread</div>", thread_root: @target)
    log_in_as @member
    get unfurl_path(@target), as: :json

    assert_response :success
    unfurl = response.parsed_body["unfurl"]
    assert_equal @target.id, unfurl["id"]
    assert_equal false, unfurl["deleted"]
    assert_equal({ "id" => @private.id, "name" => "unfurl-private", "kind" => "private_channel" }, unfurl["channel"])
    assert_equal "Mo Member", unfurl.dig("user", "name")
    assert_equal "Line one\nLine two @here", unfurl["excerpt"]
    assert_equal 0, unfurl["file_count"]
    assert_nil unfurl["thread_root_id"]

    get unfurl_path(reply), as: :json
    assert_response :success
    assert_equal @target.id, response.parsed_body.dig("unfurl", "thread_root_id")
  end

  test "someone outside a private channel gets 404, with nothing about the message" do
    log_in_as @outsider
    get unfurl_path(@target), as: :json

    assert_response :not_found
    assert_not_includes response.body, "Line one"
    assert_not_includes response.body, "unfurl-private"
  end

  test "a public channel unfurls for anyone in the organization but a guest" do
    log_in_as @outsider
    get unfurl_path(@public_target), as: :json
    assert_response :success
    assert_equal "Out in the open", response.parsed_body.dig("unfurl", "excerpt")

    log_in_as @guest
    get unfurl_path(@public_target), as: :json
    assert_response :not_found
  end

  test "another organization's message is 404, even for someone in both" do
    other_org = Organization.create!(name: "Unfurl Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @member, organization: other_org, role: "member")
    other_channel = Channel.create!(name: "elsewhere", kind: :public_channel, organization: other_org, created_by: @member)
    ChannelMembership.create!(user: @member, channel: other_channel)
    elsewhere = other_channel.messages.create!(user: @member, content: "<div>Other org secret</div>")

    log_in_as @member
    get unfurl_path(elsewhere), as: :json

    assert_response :not_found
    assert_not_includes response.body, "Other org secret"
  end

  test "a message from another channel under this channel's path is 404" do
    log_in_as @outsider
    get "/api/v1/channels/#{@public.id}/messages/#{@target.id}/unfurl", as: :json

    assert_response :not_found
  end

  test "a deleted message is only deleted: true" do
    @target.update_columns(deleted_at: Time.current)
    log_in_as @member
    get unfurl_path(@target), as: :json

    assert_response :success
    unfurl = response.parsed_body["unfurl"]
    assert_equal true, unfurl["deleted"]
    assert_nil unfurl["excerpt"]
    assert_nil unfurl["user"]
    assert_nil unfurl["channel"]
  end

  test "a DM unfurls for its members only, named for the viewer" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    secret = dm.messages.create!(user: @user, content: "<div>Just between us</div>")

    log_in_as @member
    get unfurl_path(secret), as: :json
    assert_response :success
    unfurl = response.parsed_body["unfurl"]
    assert_equal "direct_message", unfurl.dig("channel", "kind")
    assert_equal "Una Owner", unfurl.dig("channel", "name")
    assert_equal "Just between us", unfurl["excerpt"]

    log_in_as @outsider
    get unfurl_path(secret), as: :json
    assert_response :not_found
  end

  test "the linking message carries only the link, also over cable, and nothing is fetched" do
    log_in_as @user
    broadcasts = []
    NotificationBroadcaster.stub(:deliver_to_users, ->(users:, payload:) { broadcasts << payload }) do
      NotificationBroadcaster.stub(:deliver, ->(*_args, **_kwargs) { }) do
        LinkPreviewFetcher.stub(:fetch, ->(_url) { flunk "a message link was fetched" }) do
          perform_enqueued_jobs do
            post "/api/v1/channels/#{@public.id}/messages", params: { message: { content: "<div>Look #{link_to(@target)}</div>" } }, as: :json
          end
        end
      end
    end

    assert_response :success
    message = response.parsed_body["message"]
    assert_equal link_to(@target), message["message_unfurl_url"]
    assert_nil message["link_preview"]
    assert_not_includes response.body, "Line one"
    assert broadcasts.none? { |payload| payload.to_json.include?("Line one") }
  end

  test "the author's × removes the unfurl and an edit keeping the link doesn't bring it back" do
    linking = @public.messages.create!(user: @user, content: "<div>See #{link_to(@target)}</div>")
    log_in_as @user
    get "/api/v1/channels/#{@public.id}/messages", as: :json
    listed = response.parsed_body["messages"].find { |m| m["id"] == linking.id }
    assert_equal link_to(@target), listed["message_unfurl_url"]

    broadcasts = []
    NotificationBroadcaster.stub(:deliver_to_users, ->(users:, payload:) { broadcasts << payload }) do
      delete "/api/v1/channels/#{@public.id}/messages/#{linking.id}/link_preview", as: :json
    end
    assert_response :success
    assert_nil response.parsed_body.dig("message", "message_unfurl_url")
    assert_equal link_to(@target), linking.reload.link_preview_removed_url
    payload = broadcasts.sole
    assert_equal "link_preview", payload[:type]
    assert payload.key?(:message_unfurl_url)
    assert_nil payload[:message_unfurl_url]

    patch "/api/v1/channels/#{@public.id}/messages/#{linking.id}",
      params: { message: { content: "<div>See again #{link_to(@target)}</div>" } }, as: :json
    assert_response :success
    assert_nil response.parsed_body.dig("message", "message_unfurl_url")
  end

  test "the organization's link preview switch hides unfurls" do
    @public.messages.create!(user: @user, content: "<div>See #{link_to(@target)}</div>")
    @organization.update!(link_previews_enabled: false)
    log_in_as @user
    get "/api/v1/channels/#{@public.id}/messages", as: :json

    assert response.parsed_body["messages"].all? { |m| m["message_unfurl_url"].nil? }
  end
end
