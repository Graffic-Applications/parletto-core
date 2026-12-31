require "test_helper"

# An edited message tells people when it was last edited, for the
# "(edited)" tooltip (PCORE-932): in the edit's reply and the channel's and
# thread's reads. Never edited, it has no edited_at; a bot's reads don't have it.
class MessageEditedAtTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("edited-at-owner@example.com", "Edited Owner")
    @organization = create_organization("Edited At Org")
    @channel = create_channel("edited-at-room")
    ChannelMembership.create!(user: @user, channel: @channel)

    @root = @channel.messages.create!(user: @user, content: "<div>Original</div>")
    @untouched = @channel.messages.create!(user: @user, content: "<div>Never edited</div>")
    @reply = @channel.messages.create!(user: @user, content: "<div>A reply</div>", thread_root: @root)
    log_in_as @user
  end

  def edit(message, content)
    patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: content } }, as: :json
    assert_response :success
    response.parsed_body["message"]
  end

  def listed(id)
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].find { |m| m["id"] == id }
  end

  test "an edited message has when it was last edited, an unedited one doesn't" do
    travel_to Time.utc(2026, 12, 30, 16, 12) do
      assert_equal "2026-12-30T16:12:00Z", edit(@root, "<div>First edit</div>")["edited_at"]
    end
    travel_to Time.utc(2026, 12, 30, 17, 5) do
      edit(@root, "<div>Second edit</div>")
    end

    edited = listed(@root.id)
    assert_equal true, edited["edited"]
    assert_equal "2026-12-30T17:05:00Z", edited["edited_at"]
    assert_equal @root.reload.edited_at.iso8601, edited["edited_at"]

    untouched = listed(@untouched.id)
    assert_equal false, untouched["edited"]
    assert_not untouched.key?("edited_at")
  end

  test "an edited thread reply has it in the thread" do
    edit(@reply, "<div>A better reply</div>")

    get "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/thread", as: :json
    assert_response :success
    reply = response.parsed_body["replies"].find { |m| m["id"] == @reply.id }
    assert_equal @reply.reload.edited_at.iso8601, reply["edited_at"]
  end

  test "a bot's reads don't have it" do
    edit(@root, "<div>Edited</div>")
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Edited bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)

    get "/api/v1/channels/#{@channel.id}/messages", headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :success
    message = response.parsed_body["messages"].find { |m| m["id"] == @root.id }
    assert_equal true, message["edited"]
    assert_not message.key?("edited_at")
  end
end
