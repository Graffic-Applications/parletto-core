require "test_helper"

# PCORE-82: editing or deleting someone else's message must answer 403 with the
# specific reason, not the generic "Message could not be updated/deleted."
# Non-members of the channel still get 404 (authorization audit).
class MessageEditDeleteErrorsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("errors-owner@example.com", "Errors Owner")
    @author = create_user("errors-author@example.com", "Errors Author")
    @member = create_user("errors-member@example.com", "Errors Member")
    @outsider = create_user("errors-outsider@example.com", "Errors Outsider")
    @organization = create_organization("Edit Delete Errors Org")
    [ @author, @member, @outsider ].each do |u|
      OrganizationMembership.create!(user: u, organization: @organization, role: "member")
    end

    @channel = Channel.create!(name: "edit-delete-errors", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @author, @member ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
    @message = @channel.messages.create!(user: @author, content: "<div>author's words</div>")
  end

  test "editing someone else's message answers 403 with the specific error" do
    log_in_as @member
    patch message_path, params: { message: { content: "<div>hijacked</div>" } }, as: :json

    assert_response :forbidden
    assert_equal [ "You can only edit your own messages." ], response.parsed_body["errors"]
    assert_equal "author's words", @message.reload.content.to_plain_text.strip
  end

  test "deleting someone else's message answers 403 with the specific error" do
    log_in_as @member
    delete message_path, as: :json

    assert_response :forbidden
    assert_equal [ "You can only delete your own messages." ], response.parsed_body["errors"]
    assert_not @message.reload.deleted?
  end

  test "an organization owner can still delete a member's message" do
    log_in_as @user
    delete message_path, as: :json

    assert_response :success
    assert @message.reload.deleted?
  end

  # PCORE-309
  test "an owner deleting a member's message records message_deleted_by_owner without the content" do
    log_in_as @user
    assert_difference -> { AuditEvent.count }, 1 do
      delete message_path, as: :json
    end

    event = AuditEvent.last
    assert_equal "message_deleted_by_owner", event.action
    assert_equal @organization, event.organization
    assert_equal @user, event.actor
    assert_equal @author, event.target
    assert_equal({ "message_id" => @message.id, "channel_id" => @channel.id, "channel_name" => "edit-delete-errors",
      "author_id" => @author.id, "app_message" => false, "thread_reply" => false }, event.metadata)
    assert_not_includes event.metadata.to_json, "author's words"
    assert_includes AuditEvent::KINDS["channels"], event.action
  end

  test "an owner deleting a thread reply in a direct message records it without a channel name" do
    dm = Channel.find_or_create_dm([ @user.id, @author.id ], @organization)
    root = dm.messages.create!(user: @user, content: "<div>root</div>")
    reply = dm.messages.create!(user: @author, thread_root: root, content: "<div>reply</div>")

    log_in_as @user
    delete "/api/v1/channels/#{dm.id}/messages/#{reply.id}", as: :json

    assert_response :success
    event = AuditEvent.last
    assert_equal "message_deleted_by_owner", event.action
    assert_nil event.metadata["channel_name"]
    assert event.metadata["thread_reply"]
  end

  test "an owner deleting an app message records it with no target" do
    app_message = @channel.messages.create!(user: @user, app_name: "Deploys", content: "<div>shipped</div>")

    log_in_as @user
    assert_difference -> { AuditEvent.count }, 1 do
      delete "/api/v1/channels/#{@channel.id}/messages/#{app_message.id}", as: :json
    end

    event = AuditEvent.last
    assert_nil event.target
    assert_nil event.metadata["author_id"]
    assert event.metadata["app_message"]
  end

  test "deleting your own message records nothing, for a member or an owner" do
    own = @channel.messages.create!(user: @user, content: "<div>mine</div>")
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      delete "/api/v1/channels/#{@channel.id}/messages/#{own.id}", as: :json
    end
    assert_response :success

    log_in_as @author
    assert_no_difference -> { AuditEvent.count } do
      delete message_path, as: :json
    end
    assert_response :success
  end

  test "a member refused deleting someone else's message records nothing" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      delete message_path, as: :json
    end
    assert_response :forbidden
  end

  test "editing a poll message answers 422 with the poll error" do
    poll_message = @channel.messages.create!(user: @author, content: "<div>Lunch?</div>")
    poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Soup])
    poll.message = poll_message
    poll.save!

    log_in_as @author
    patch "/api/v1/channels/#{@channel.id}/messages/#{poll_message.id}",
      params: { message: { content: "<div>Dinner?</div>" } }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Polls can't be edited." ], response.parsed_body["errors"]
  end

  test "a non-member of the channel gets 404 for edit and delete" do
    log_in_as @outsider

    patch message_path, params: { message: { content: "<div>hijacked</div>" } }, as: :json
    assert_response :not_found

    delete message_path, as: :json
    assert_response :not_found

    assert_not @message.reload.deleted?
  end

  private

  def message_path
    "/api/v1/channels/#{@channel.id}/messages/#{@message.id}"
  end
end
