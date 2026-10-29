require "test_helper"

# PCORE-258: a public channel can be read before joining it. Its page, messages,
# threads, pins and bookmarks are open to every member of the organization;
# posting, replying, reacting and the other changes stay members only.
# Private channels and DMs keep 404ing for non-members, and so does every
# channel a guest (PCORE-252) wasn't added to.
class ChannelPreviewApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    # The helpers make @user the organization owner and channel creator
    @user = @author = create_user("preview-api-author@example.com", "Preview Author")
    @visitor = create_user("preview-api-visitor@example.com", "Preview Visitor")
    @organization = create_organization("Preview Api Org")
    OrganizationMembership.create!(user: @visitor, organization: @organization, role: "member")
    @channel = create_channel("preview-api-room")
    ChannelMembership.create!(user: @author, channel: @channel)
    @message = Message.create!(user: @author, channel: @channel, content: "<div>Open to everyone</div>")
    log_in_as @visitor
  end

  test "a non-member of a public channel can open it and list its messages" do
    get "/api/v1/channels/#{@channel.id}", as: :json

    assert_response :success
    channel = response.parsed_body["channel"]
    assert_equal false, channel["is_member"]
    assert_nil channel["membership"]
    assert_nil response.parsed_body["last_read_at"]
    assert_not channel["can_add_members"]
    assert_not channel["can_rename"]
    assert_not channel["can_edit_description"]
    assert_includes response.parsed_body["messages"].map { |m| m["id"] }, @message.id

    get "/api/v1/channels/#{@channel.id}/messages", as: :json

    assert_response :success
    assert_equal [ @message.id ], response.parsed_body["messages"].map { |m| m["id"] }
    assert_not ChannelMembership.exists?(user: @visitor, channel: @channel), "reading doesn't join"
  end

  test "a non-member can read a thread but not reply to it" do
    reply = Message.create!(user: @author, channel: @channel, thread_root: @message, content: "<div>A reply</div>")

    get "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/thread", as: :json
    assert_response :success
    assert_equal [ reply.id ], response.parsed_body["replies"].map { |m| m["id"] }

    assert_no_difference -> { Message.count } do
      post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/replies",
        params: { message: { content: "<div>Drive-by</div>" } }, as: :json
    end
    assert_response :not_found
  end

  test "a non-member can't post, react or edit the channel until they join" do
    assert_no_difference -> { Message.count } do
      post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>Hello?</div>" } }, as: :json
    end
    assert_response :not_found

    post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", params: { emoji: "👍" }, as: :json
    assert_response :not_found
    assert_empty @message.reactions.reload

    patch "/api/v1/channels/#{@channel.id}", params: { channel: { description: "Mine now" } }, as: :json
    assert_response :not_found
    assert_nil @channel.reload.description

    post "/api/v1/channels/#{@channel.id}/join", as: :json
    assert_response :success

    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>Hello!</div>" } }, as: :json
    assert_response :success
    assert_equal @visitor, @channel.messages.order(:id).last.user
  end

  test "a private channel stays not found for a non-member, messages and all" do
    secret = Channel.create!(name: "preview-api-secret", kind: :private_channel, organization: @organization, created_by: @author)
    @created_objects << secret
    ChannelMembership.create!(user: @author, channel: secret)
    hidden = Message.create!(user: @author, channel: secret, content: "<div>secret plans</div>")
    secret.channel_bookmarks.create!(title: "Secret board", url: "https://example.com/secret", created_by: @author)
    Pin.create!(message: hidden, channel: secret, pinned_by: @author)

    [
      "/api/v1/channels/#{secret.id}",
      "/api/v1/channels/#{secret.id}/messages",
      "/api/v1/channels/#{secret.id}/messages?around=#{hidden.id}",
      "/api/v1/channels/#{secret.id}/messages/#{hidden.id}/thread",
      "/api/v1/channels/#{secret.id}/pins",
      "/api/v1/channels/#{secret.id}/bookmarks"
    ].each do |path|
      get path, as: :json
      assert_response :not_found, path
      assert_not_includes response.body, "secret", path
    end
  end

  test "a guest can't preview a public channel they weren't added to (PCORE-252)" do
    guest = create_user("preview-api-guest@example.com", "Preview Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    Pin.create!(message: @message, channel: @channel, pinned_by: @author)
    @channel.channel_bookmarks.create!(title: "Board", url: "https://example.com/board", created_by: @author)
    Message.create!(user: @author, channel: @channel, thread_root: @message, content: "<div>A reply</div>")
    log_in_as guest

    [
      "/api/v1/channels/#{@channel.id}",
      "/api/v1/channels/#{@channel.id}/messages",
      "/api/v1/channels/#{@channel.id}/messages?around=#{@message.id}",
      "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/thread",
      "/api/v1/channels/#{@channel.id}/pins",
      "/api/v1/channels/#{@channel.id}/bookmarks"
    ].each do |path|
      get path, as: :json
      assert_response :not_found, path
      assert_not_includes response.body, "Open to everyone", path
    end

    # Once added, the guest reads it like any member
    ChannelMembership.create!(user: guest, channel: @channel)
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_response :success
    assert_equal true, response.parsed_body.dig("channel", "is_member")
  end

  test "a DM stays not found for anyone outside it" do
    dm = Channel.create!(name: "preview-api-dm", kind: :dm, organization: @organization, created_by: @author)
    @created_objects << dm
    ChannelMembership.create!(user: @author, channel: dm)
    Message.create!(user: @author, channel: dm, content: "<div>just us</div>")

    get "/api/v1/channels/#{dm.id}", as: :json
    assert_response :not_found
    get "/api/v1/channels/#{dm.id}/messages", as: :json
    assert_response :not_found
  end

  test "a public channel in another organization stays not found" do
    elsewhere = create_organization("Preview Api Elsewhere")
    foreign = Channel.create!(name: "preview-api-foreign", kind: :public_channel, organization: elsewhere, created_by: @author)
    @created_objects << foreign

    get "/api/v1/channels/#{foreign.id}", as: :json
    assert_response :not_found
    get "/api/v1/channels/#{foreign.id}/messages", as: :json
    assert_response :not_found
  end
end
