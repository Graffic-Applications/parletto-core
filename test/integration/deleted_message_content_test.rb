require "test_helper"

# A deleted message's text (and its earlier versions) must not reach
# channel members through the message JSON. Lists, threads and the DELETE
# answer send empty content; only show and edit_history give the text, and
# only to the author and the organization owners.
class DeletedMessageContentTest < ActionDispatch::IntegrationTest
  SECRET_TEXT = "secret original text"
  EDITED_TEXT = "secret edited text"

  def setup
    @created_objects = []
    @user = create_user("deleted-owner@example.com", "Deleted Owner")
    @author = create_user("deleted-author@example.com", "Deleted Author")
    @member = create_user("deleted-member@example.com", "Deleted Member")
    @organization = create_organization("Deleted Content Org")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = Channel.create!(name: "deleted-content", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @author, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
  end

  test "the DELETE answer, index and channel show send empty content for a deleted message" do
    log_in_as @author
    message = post_message("<div>#{SECRET_TEXT} @Deleted Member</div>")
    edit_message(message, "<div>#{EDITED_TEXT}</div>")

    delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success
    assert_tombstone response.parsed_body["message"]

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    assert_tombstone find_message(response.parsed_body["messages"], message)
    assert_no_secret

    get "/api/v1/channels/#{@channel.id}", params: { include: "messages" }, as: :json
    assert_response :success
    assert_tombstone find_message(response.parsed_body["messages"], message)
    assert_no_secret
  end

  test "a thread sends empty content for a deleted root and a deleted reply" do
    log_in_as @author
    root = post_message("<div>#{SECRET_TEXT} root</div>")
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: "<div>#{SECRET_TEXT} reply</div>" } }, as: :json
    assert_response :success
    reply = root.replies.sole
    kept = root.replies.create!(user: @author, channel: @channel, content: "<div>still here</div>")

    [ reply, root ].each do |m|
      delete "/api/v1/channels/#{@channel.id}/messages/#{m.id}", as: :json
      assert_response :success
    end

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/messages/#{root.id}/thread", as: :json
    assert_response :success
    body = response.parsed_body
    assert_tombstone body["root_message"]
    assert_tombstone find_message(body["replies"], reply)
    assert_includes find_message(body["replies"], kept)["content"], "still here"
    assert_no_secret
  end

  test "edit_history of a deleted message is 404 for other members, readable by the author and owners" do
    log_in_as @author
    message = post_message("<div>#{SECRET_TEXT}</div>")
    edit_message(message, "<div>#{EDITED_TEXT}</div>")
    delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/messages/#{message.id}/edit_history", as: :json
    assert_response :not_found
    assert_no_secret

    [ @author, @user ].each do |viewer|
      log_in_as viewer
      get "/api/v1/channels/#{@channel.id}/messages/#{message.id}/edit_history", as: :json
      assert_response :success, "edit_history refused #{viewer.name}"
      body = response.parsed_body
      assert_includes body.dig("current_version", "content"), EDITED_TEXT
      assert_includes body["edits"].sole["content"], SECRET_TEXT
    end
  end

  test "edit_history of a live message stays readable by every channel member" do
    log_in_as @author
    message = post_message("<div>#{SECRET_TEXT}</div>")
    edit_message(message, "<div>#{EDITED_TEXT}</div>")

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/messages/#{message.id}/edit_history", as: :json
    assert_response :success
    assert_includes response.parsed_body["edits"].sole["content"], SECRET_TEXT
  end

  test "an organization owner can still view the deleted content through show" do
    log_in_as @author
    message = post_message("<div>#{SECRET_TEXT}</div>")
    delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success
    assert_includes response.parsed_body.dig("message", "content"), SECRET_TEXT

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :forbidden
    assert_no_secret
  end

  private

  def post_message(content)
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: content } }, as: :json
    assert_response :success
    @channel.messages.find(response.parsed_body.dig("message", "id"))
  end

  def edit_message(message, content)
    patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}",
      params: { message: { content: content } }, as: :json
    assert_response :success
  end

  def find_message(messages, message)
    messages.find { |m| m["id"] == message.id } || flunk("message #{message.id} missing from the response")
  end

  def assert_tombstone(json)
    assert json["deleted"], "message is not marked deleted"
    assert_equal "", json["content"]
    assert_nil json["link_preview"]
    assert_nil json["poll"]
  end

  def assert_no_secret
    assert_not_includes response.body, "secret", "the response leaked a deleted message's text"
  end
end
