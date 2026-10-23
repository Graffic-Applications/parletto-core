require "test_helper"

# PCORE-138: a deleted root message takes no new thread replies. POST replies
# answers 404 like the other deleted-message actions and creates nothing, while
# the replies it already had stay readable through GET thread.
class DeletedThreadReplyTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("reply-deleted-author@example.com", "Reply Author")
    @member = create_user("reply-deleted-member@example.com", "Reply Member")
    @organization = create_organization("Reply Deleted Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = Channel.create!(name: "reply-deleted", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }

    @root = @channel.messages.create!(user: @user, content: "<div>root</div>")
    @reply = @channel.messages.create!(user: @member, content: "<div>earlier reply</div>",
      thread_root_id: @root.id)
  end

  def post_reply(message_id)
    post "/api/v1/channels/#{@channel.id}/messages/#{message_id}/replies",
      params: { message: { content: "<div>hi</div>" } }, as: :json
  end

  test "replying to a deleted root is 404 and creates nothing" do
    @root.update_columns(deleted_at: Time.current)
    log_in_as @member

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      assert_no_difference -> { Message.count } do
        post_reply(@root.id)
      end
    end

    assert_response :not_found
    assert_empty broadcasts
  end

  test "replying via a reply id under a deleted root is 404 too" do
    @root.update_columns(deleted_at: Time.current)
    log_in_as @member

    assert_no_difference -> { Message.count } do
      post_reply(@reply.id)
    end

    assert_response :not_found
  end

  test "existing replies under a deleted root still load" do
    @root.update_columns(deleted_at: Time.current)
    log_in_as @member

    get "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/thread", as: :json

    assert_response :success
    body = response.parsed_body
    assert body["root_message"]["deleted"]
    assert_equal [ @reply.id ], body["replies"].map { |m| m["id"] }
  end

  test "replying to a live root still works" do
    log_in_as @member

    assert_difference -> { @root.replies.count }, 1 do
      post_reply(@root.id)
    end

    assert_response :success
    assert_equal @root.id, response.parsed_body["root_message_id"]
  end
end
