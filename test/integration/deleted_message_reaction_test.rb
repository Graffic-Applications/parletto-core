require "test_helper"

# PCORE-106: reactions on a deleted message are gone like the message. Adding
# (POST toggle) or removing (DELETE reactions/:emoji) a reaction answers 404,
# and no Reaction rows change and nothing is broadcast.
class DeletedMessageReactionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("react-deleted-author@example.com", "React Author")
    @member = create_user("react-deleted-member@example.com", "React Member")
    @organization = create_organization("React Deleted Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = Channel.create!(name: "react-deleted", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }

    @message = @channel.messages.create!(user: @user, content: "<div>hello</div>")
  end

  test "a member's POST reaction on a deleted message is 404 and changes nothing" do
    @message.update_columns(deleted_at: Time.current)
    log_in_as @member

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      assert_no_difference -> { Reaction.count } do
        post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions",
          params: { emoji: "👍" }, as: :json
      end
    end

    assert_response :not_found
    assert_empty broadcasts
  end

  test "toggling off an existing reaction on a deleted message is 404 and keeps it" do
    @message.reactions.create!(user: @member, emoji: "👍")
    @message.update_columns(deleted_at: Time.current)
    log_in_as @member

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      assert_no_difference -> { Reaction.count } do
        post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions",
          params: { emoji: "👍" }, as: :json
      end
    end

    assert_response :not_found
    assert_empty broadcasts
  end

  test "DELETE of an existing reaction on a deleted message is 404 and keeps it" do
    @message.reactions.create!(user: @member, emoji: "👍")
    @message.update_columns(deleted_at: Time.current)
    log_in_as @member

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      assert_no_difference -> { Reaction.count } do
        delete "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions/#{ERB::Util.url_encode("👍")}",
          as: :json
      end
    end

    assert_response :not_found
    assert_empty broadcasts
  end

  test "reacting to a live message still adds and removes" do
    log_in_as @member

    assert_difference -> { @message.reactions.count }, 1 do
      post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions",
        params: { emoji: "👍" }, as: :json
    end
    assert_response :success
    assert_equal "added", response.parsed_body["action"]

    assert_difference -> { @message.reactions.count }, -1 do
      delete "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions/#{ERB::Util.url_encode("👍")}",
        as: :json
    end
    assert_response :success
  end
end
