require "test_helper"

# Saved messages. GET /api/v1/saved_messages lists the current
# user's saves in the current organization; POST and DELETE
# /api/v1/messages/:id/save save and unsave. Only messages in channels the
# user is a member of can be saved or are listed.
class SavedMessagesApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("saved-api-me@example.com", "Saved Me")
    @other = create_user("saved-api-other@example.com", "Saved Other")
    @organization = create_organization("Saved Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("saved-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def send_message(text, channel: @channel, thread_root: nil)
    Message.create!(user: @other, channel: channel, thread_root: thread_root, content: "<div>#{text}</div>")
  end

  def save(message)
    post "/api/v1/messages/#{message.id}/save", as: :json
  end

  def unsave(message)
    delete "/api/v1/messages/#{message.id}/save", as: :json
  end

  def list(status: nil)
    get "/api/v1/saved_messages", params: status ? { status: status } : {}, as: :json
  end

  def complete(message, completed = true)
    patch "/api/v1/messages/#{message.id}/save", params: { completed: completed }, as: :json
  end

  test "a member saves a message, privately, with the channel it is in" do
    message = send_message("Read this later")

    save(message)

    assert_response :success
    saved = SavedMessage.sole
    assert_equal [ @user, message ], [ saved.user, saved.message ]
    body = response.parsed_body["saved_message"]
    assert_equal message.id, body["message_id"]
    assert_equal "Read this later", body.dig("message", "excerpt")
    assert_equal "Saved Other", body.dig("message", "user", "name")
    assert_equal({ "id" => @channel.id, "name" => "saved-api-room", "kind" => "public_channel" }, body["channel"])
  end

  test "saving twice is idempotent" do
    message = send_message("Once only")

    save(message)
    save(message)

    assert_response :success
    assert_equal 1, SavedMessage.where(user: @user, message: message).count
  end

  test "unsaving removes only the user's own save, and is idempotent" do
    message = send_message("Shared")
    SavedMessage.create!(user: @user, message: message)
    SavedMessage.create!(user: @other, message: message)

    unsave(message)
    assert_response :success
    unsave(message)
    assert_response :success

    assert_equal [ @other ], SavedMessage.where(message: message).map(&:user)
  end

  test "a message in a channel the user is not in cannot be saved" do
    secret = Channel.create!(name: "saved-api-secret", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @other, channel: secret)

    save(send_message("Not for you", channel: secret))

    assert_response :not_found
    assert_equal 0, SavedMessage.count
  end

  test "a deleted message cannot be saved" do
    message = send_message("Gone")
    message.update_column(:deleted_at, Time.current)

    save(message)

    assert_response :not_found
  end

  test "the list is newest save first, says where each message is, and includes thread replies" do
    root = send_message("Root")
    reply = send_message("A reply worth keeping", thread_root: root)
    SavedMessage.create!(user: @user, message: root, created_at: 1.hour.ago)
    SavedMessage.create!(user: @user, message: reply)
    SavedMessage.create!(user: @other, message: send_message("Someone else's"))

    list

    assert_response :success
    entries = response.parsed_body["saved_messages"]
    assert_equal [ reply.id, root.id ], entries.map { |e| e["message_id"] }
    assert_equal root.id, entries.first["thread_root_id"]
    assert_equal "saved-api-room", entries.first.dig("channel", "name")
    assert_equal [ reply.id, root.id ].sort, response.parsed_body["message_ids"].sort
  end

  test "the list hides messages from channels the user left and deleted messages" do
    kept = send_message("Kept")
    other_room = create_channel("saved-api-left")
    ChannelMembership.create!(user: @user, channel: other_room)
    left_behind = send_message("Left behind", channel: other_room)
    deleted = send_message("Deleted")
    [ kept, left_behind, deleted ].each { |m| SavedMessage.create!(user: @user, message: m) }
    ChannelMembership.find_by!(user: @user, channel: other_room).destroy!
    deleted.update_column(:deleted_at, Time.current)

    list

    assert_equal [ kept.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
    assert_equal [ kept.id ], response.parsed_body["message_ids"]
  end

  test "the list only shows the current organization's saves" do
    elsewhere = Organization.create!(name: "Saved Elsewhere")
    @created_objects << elsewhere
    OrganizationMembership.create!(user: @user, organization: elsewhere, role: "owner")
    there = Channel.create!(name: "saved-api-there", organization: elsewhere, created_by: @user)
    @created_objects << there
    ChannelMembership.create!(user: @user, channel: there)
    here = send_message("Here")
    SavedMessage.create!(user: @user, message: here)
    SavedMessage.create!(user: @user, message: Message.create!(user: @user, channel: there, content: "<div>There</div>"))

    list

    assert_equal [ here.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
  end

  test "a DM is named after the other person" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    SavedMessage.create!(user: @user, message: send_message("Psst", channel: dm))

    list

    assert_equal({ "id" => dm.id, "name" => "Saved Other", "kind" => "direct_message" },
      response.parsed_body["saved_messages"].sole["channel"])
  end

  test "requires login" do
    delete session_path
    list
    assert_response :unauthorized
  end

  test "marking a save completed moves it from in progress to completed, and back" do
    done = send_message("Done soon")
    pending = send_message("Still to do")
    SavedMessage.create!(user: @user, message: done, created_at: 1.hour.ago)
    SavedMessage.create!(user: @user, message: pending)

    complete(done)

    assert_response :success
    body = response.parsed_body["saved_message"]
    assert_equal done.id, body["message_id"]
    assert_not_nil body["completed_at"]

    list(status: "in_progress")
    assert_equal [ pending.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
    list(status: "completed")
    assert_equal [ done.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }

    # Without a status, every save as before, plus which are completed
    list
    assert_equal [ pending.id, done.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
    assert_equal [ nil, body["completed_at"] ], response.parsed_body["saved_messages"].map { |e| e["completed_at"] }
    assert_equal [ done.id, pending.id ].sort, response.parsed_body["message_ids"].sort
    assert_equal [ done.id ], response.parsed_body["completed_message_ids"]

    complete(done, false)

    assert_response :success
    assert_nil response.parsed_body.dig("saved_message", "completed_at")
    list(status: "completed")
    assert_empty response.parsed_body["saved_messages"]
    assert_empty response.parsed_body["completed_message_ids"]
    list(status: "in_progress")
    assert_equal [ pending.id, done.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
  end

  test "unsaving a completed save removes it" do
    message = send_message("Done and gone")
    SavedMessage.create!(user: @user, message: message, completed_at: Time.current)

    unsave(message)

    assert_response :success
    assert_not SavedMessage.exists?(user: @user, message: message)
    list(status: "completed")
    assert_empty response.parsed_body["saved_messages"]
  end

  test "completing a message that isn't saved is a 404, and another user's save is untouched" do
    message = send_message("Theirs")
    theirs = SavedMessage.create!(user: @other, message: message)

    complete(message)

    assert_response :not_found
    assert_nil theirs.reload.completed_at
  end

  test "completing without saying completed is a 422" do
    message = send_message("Say what")
    SavedMessage.create!(user: @user, message: message)

    patch "/api/v1/messages/#{message.id}/save", params: {}, as: :json

    assert_response :unprocessable_content
    assert_nil SavedMessage.sole.completed_at
  end

  test "an unknown status lists every save" do
    message = send_message("Anything")
    SavedMessage.create!(user: @user, message: message, completed_at: Time.current)

    list(status: "bogus")

    assert_equal [ message.id ], response.parsed_body["saved_messages"].map { |e| e["message_id"] }
  end
end
