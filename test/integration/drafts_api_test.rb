require "test_helper"

# Drafts synced across devices. GET /api/v1/drafts lists the current user's
# drafts in the current organization; PUT /api/v1/drafts saves one for a
# channel or thread and DELETE removes it. Only channels the user is a member
# of count; each change is pushed to the user's own stream and no one else's.
class DraftsApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("drafts-api-me@example.com", "Drafts Me")
    @other = create_user("drafts-api-other@example.com", "Drafts Other")
    @organization = create_organization("Drafts Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("drafts-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def save_draft(body, channel: @channel, parent: nil)
    put "/api/v1/drafts", params: { channel_id: channel.id, parent_message_id: parent&.id, body: body }, as: :json
  end

  def list
    get "/api/v1/drafts", as: :json
    response.parsed_body["drafts"]
  end

  def pushes_to(user)
    broadcasts(NotificationsChannel.broadcasting_for(user)).map { |data| JSON.parse(data) }
      .select { |data| data["type"] == "draft_update" }
  end

  test "a member saves a channel draft, lists it and removes it" do
    save_draft("<div>Half a <strong>thought</strong></div>")

    assert_response :success
    draft = Draft.sole
    assert_equal [ @user, @organization, @channel, nil ], [ draft.user, draft.organization, draft.channel, draft.parent_message ]
    assert_equal "<div>Half a <strong>thought</strong></div>", draft.body

    listed = list
    assert_equal 1, listed.size
    assert_equal({ "organization_id" => @organization.id, "channel_id" => @channel.id, "parent_message_id" => nil,
      "body" => "<div>Half a <strong>thought</strong></div>" }, listed.first.except("updated_at"))

    saved_at = Time.iso8601(listed.first["updated_at"])
    delete "/api/v1/drafts", params: { channel_id: @channel.id }, as: :json
    assert_response :success
    assert_empty Draft.all
    # When it went, so the client can tell late pushes of older saves apart
    assert_operator Time.iso8601(response.parsed_body["removed_at"]), :>=, saved_at
    # Idempotent
    delete "/api/v1/drafts", params: { channel_id: @channel.id }, as: :json
    assert_response :success
    assert response.parsed_body["removed_at"].present?
  end

  test "saving again updates the one draft, and an empty body removes it" do
    save_draft("<div>One</div>")
    save_draft("<div>Two</div>")

    assert_equal [ "<div>Two</div>" ], Draft.pluck(:body)

    save_draft("<div><br></div>")
    assert_response :success
    assert_nil response.parsed_body["draft"]
    assert_empty Draft.all
  end

  test "a thread draft is kept apart from the channel's" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")

    save_draft("<div>In the channel</div>")
    save_draft("<div>In the thread</div>", parent: root)

    assert_equal 2, Draft.count
    assert_equal({ nil => "<div>In the channel</div>", root.id => "<div>In the thread</div>" },
      list.to_h { |d| [ d["parent_message_id"], d["body"] ] })

    delete "/api/v1/drafts", params: { channel_id: @channel.id, parent_message_id: root.id }, as: :json
    assert_equal [ nil ], Draft.pluck(:parent_message_id)
  end

  test "the body is cleaned like a message's" do
    save_draft(%(<div onclick="steal()">Hi<script>alert(1)</script><img src=x onerror="steal()"></div>))

    body = Draft.sole.body
    assert_includes body, "Hi"
    assert_not_includes body, "script"
    assert_not_includes body, "onclick"
    assert_not_includes body, "onerror"
  end

  test "a channel the user is not a member of is a 404, and is never listed" do
    private_room = Channel.create!(name: "drafts-api-private", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << private_room
    ChannelMembership.create!(user: @other, channel: private_room)

    save_draft("<div>Let me in</div>", channel: private_room)
    assert_response :not_found
    delete "/api/v1/drafts", params: { channel_id: private_room.id }, as: :json
    assert_response :not_found
    assert_empty Draft.all
  end

  test "a public channel the user hasn't joined is a 404 too" do
    open_room = create_channel("drafts-api-open")

    save_draft("<div>Not joined</div>", channel: open_room)

    assert_response :not_found
  end

  test "a thread root in another channel is a 404" do
    elsewhere = create_channel("drafts-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: elsewhere)
    root = Message.create!(user: @other, channel: elsewhere, content: "<div>Root</div>")

    save_draft("<div>Mixed up</div>", parent: root)

    assert_response :not_found
    assert_empty Draft.all
  end

  test "a draft in a channel the user left, or one deleted, or under a deleted root, is not listed" do
    left = create_channel("drafts-api-left")
    membership = ChannelMembership.create!(user: @user, channel: left)
    gone = create_channel("drafts-api-gone")
    ChannelMembership.create!(user: @user, channel: gone)
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    Draft.create!(user: @user, organization: @organization, channel: left, body: "<div>Left</div>")
    Draft.create!(user: @user, organization: @organization, channel: gone, body: "<div>Gone</div>")
    Draft.create!(user: @user, organization: @organization, channel: @channel, parent_message: root, body: "<div>Reply</div>")
    kept = Draft.create!(user: @user, organization: @organization, channel: @channel, body: "<div>Kept</div>")

    membership.destroy!
    gone.update!(deleted_at: Time.current)
    root.update!(deleted_at: Time.current)

    assert_equal [ kept.body ], list.map { |d| d["body"] }
  end

  test "drafts are private to their author and the current organization" do
    elsewhere = Organization.create!(name: "Drafts Elsewhere")
    @created_objects << elsewhere
    OrganizationMembership.create!(user: @user, organization: elsewhere, role: "owner")
    there = Channel.create!(name: "drafts-api-there", organization: elsewhere, created_by: @user)
    @created_objects << there
    ChannelMembership.create!(user: @user, channel: there)
    Draft.create!(user: @user, organization: elsewhere, channel: there, body: "<div>There</div>")
    Draft.create!(user: @other, organization: @organization, channel: @channel, body: "<div>Theirs</div>")
    Draft.create!(user: @user, organization: @organization, channel: @channel, body: "<div>Mine</div>")

    assert_equal [ "<div>Mine</div>" ], list.map { |d| d["body"] }

    # The other organization's channel can't be written from this one
    save_draft("<div>Cross</div>", channel: there)
    assert_response :not_found
    assert_equal "<div>There</div>", Draft.find_by!(channel: there).body
  end

  test "a save or removal is pushed to the author only" do
    save_draft("<div>For my phone</div>")

    pushed = pushes_to(@user)
    assert_equal 1, pushed.size
    assert_equal [ @channel.id, nil, "<div>For my phone</div>", @organization.id ],
      pushed.first.values_at("channel_id", "parent_message_id", "body", "organization_id")
    assert_empty pushes_to(@other)

    delete "/api/v1/drafts", params: { channel_id: @channel.id }, as: :json

    pushed = pushes_to(@user)
    assert_equal 2, pushed.size
    assert_nil pushed.last["body"]
    assert_empty pushes_to(@other)
  end

  test "sending a message removes the channel draft; a reply removes the thread draft" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    save_draft("<div>Channel text</div>")
    save_draft("<div>Reply text</div>", parent: root)

    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies", params: { message: { content: "<div>Reply text</div>" } }, as: :json
    assert_response :success
    assert_equal [ nil ], Draft.pluck(:parent_message_id)

    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>Channel text</div>" } }, as: :json
    assert_response :success
    assert_empty Draft.all
    assert_nil pushes_to(@user).last["body"]
  end

  test "an oversized body is refused" do
    save_draft("<div>#{"a" * (Draft::MAX_BODY_BYTES + 1)}</div>")

    assert_response :unprocessable_entity
    assert_empty Draft.all
  end

  test "signed out is refused" do
    delete session_path

    get "/api/v1/drafts", as: :json

    assert_response :unauthorized
  end
end
