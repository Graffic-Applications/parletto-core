require "test_helper"

# PCORE-102: a deleted message can't be edited, not even by its author. PATCH
# answers 404 like other access to a deleted message, and nothing is saved,
# parsed, enqueued or broadcast.
class DeletedMessageEditTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("edit-deleted-author@example.com", "Edit Author")
    @member = create_user("edit-deleted-member@example.com", "Edit Member")
    @organization = create_organization("Edit Deleted Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = Channel.create!(name: "edit-deleted", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
  end

  test "the author's PATCH on their deleted message is 404 and changes nothing" do
    log_in_as @user
    post "/api/v1/channels/#{@channel.id}/messages",
      params: { message: { content: "<div>original</div>" } }, as: :json
    assert_response :success
    message = @channel.messages.find(response.parsed_body.dig("message", "id"))

    delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success
    clear_enqueued_jobs

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      assert_no_difference [ -> { MessageEdit.count }, -> { Mention.count } ] do
        patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}",
          params: { message: { content: "<div>edited @Edit Member https://example.com</div>" } }, as: :json
      end
    end

    assert_response :not_found
    assert_no_enqueued_jobs
    assert_empty broadcasts
    message.reload
    assert_includes message.content.to_plain_text, "original"
    assert_nil message.edited_at
  end

  test "MessageEditService refuses a deleted message" do
    message = @channel.messages.create!(user: @user, content: "<div>original</div>")
    message.update_columns(deleted_at: Time.current)

    result = MessageEditService.update(message: message, params: { content: "<div>edited</div>" },
      user: @user, organization: @organization)

    assert_not result.success
    assert_equal [ "Deleted messages can't be edited." ], result.errors
    assert_includes message.reload.content.to_plain_text, "original"
    assert_empty message.message_edits
  end

  test "editing a live message still works" do
    log_in_as @user
    message = @channel.messages.create!(user: @user, content: "<div>original</div>")

    patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}",
      params: { message: { content: "<div>edited</div>" } }, as: :json

    assert_response :success
    assert_includes message.reload.content.to_plain_text, "edited"
    assert_equal 1, message.message_edits.count
  end
end
