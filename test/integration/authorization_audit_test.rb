require "test_helper"

# PCORE-86: every API entry point that takes a channel, message, poll, file or
# organization id hides private channels, DMs and other organizations from
# people who aren't in them. They get 404 (the same as a missing record, so
# nothing is revealed) and nothing changes.
class AuthorizationAuditTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("audit-owner@example.com", "Audit Owner")
    @member = create_user("audit-member@example.com", "Audit Member")
    @outsider = create_user("audit-outsider@example.com", "Audit Outsider")
    @organization = create_organization("Audit Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")

    # Someone who only belongs to another organization
    @stranger = create_user("audit-stranger@example.com", "Audit Stranger")
    @other_organization = Organization.create!(name: "Other Audit Org")
    OrganizationMembership.create!(user: @stranger, organization: @other_organization, role: "owner")

    @private_channel = Channel.create!(name: "audit-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @member, channel: @private_channel)
    @dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)

    @private_message = post_with_reply(@private_channel)
    @dm_message = post_with_reply(@dm)
  end

  def post_with_reply(channel)
    message = Message.create!(user: @user, channel: channel, content: "<div>secret in #{channel.id}</div>")
    Message.create!(user: @member, channel: channel, thread_root: message, content: "<div>secret reply</div>")
    message.reactions.create!(user: @member, emoji: "👍")
    message
  end

  # Records whose count must not move when a hidden channel is poked
  WATCHED = [ Message, ChannelMembership, ThreadParticipation, Reaction, MessageEdit, Poll, PollVote ].freeze

  def snapshot
    WATCHED.to_h { |model| [ model.name, model.count ] }.merge(
      "channels" => Channel.where(id: [ @private_channel.id, @dm.id ]).order(:id)
        .pluck(:name, :archived_at, :deleted_at),
      "messages" => Message.where(channel_id: [ @private_channel.id, @dm.id ]).order(:id)
        .pluck(:deleted_at, :edited_at)
    )
  end

  # Runs the block as each user who must not see the hidden channels and
  # expects a 404 with no data from them and nothing changed.
  def assert_hidden(users: [ @outsider, @stranger ])
    users.each do |user|
      log_in_as user
      before = snapshot
      yield
      assert_response :not_found, "expected 404 for #{user.email}"
      assert_not_includes response.body, "secret", "leaked content to #{user.email}"
      assert_equal before, snapshot, "data changed for #{user.email}"
    end
  end

  def message_path(channel, message, suffix = nil)
    [ "/api/v1/channels/#{channel.id}/messages/#{message.id}", suffix ].compact.join("/")
  end

  def hidden_channels
    [ [ @private_channel, @private_message ], [ @dm, @dm_message ] ]
  end

  # --- Messages ---------------------------------------------------------------

  test "message history and threads of private channels and DMs are hidden" do
    hidden_channels.each do |channel, message|
      assert_hidden { get "/api/v1/channels/#{channel.id}/messages", as: :json }
      assert_hidden { get message_path(channel, message, "thread"), as: :json }
      assert_hidden { get message_path(channel, message), as: :json }
      assert_hidden { get message_path(channel, message, "edit_history"), as: :json }
    end
  end

  test "non-members can't post, reply, edit or delete in private channels and DMs" do
    hidden_channels.each do |channel, message|
      assert_hidden { post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "hi" } }, as: :json }
      assert_hidden { post message_path(channel, message, "replies"), params: { message: { content: "hi" } }, as: :json }
      assert_hidden { patch message_path(channel, message), params: { message: { content: "changed" } }, as: :json }
      assert_hidden { delete message_path(channel, message), as: :json }
    end
  end

  test "non-members can't forward from or into private channels and DMs" do
    public_channel = create_channel("audit-public")
    [ @outsider, @user ].each { |user| ChannelMembership.create!(user: user, channel: public_channel) }
    public_message = Message.create!(user: @outsider, channel: public_channel, content: "<div>public note</div>")

    hidden_channels.each do |channel, message|
      assert_hidden(users: [ @outsider ]) do
        post "/api/v1/messages/#{message.id}/forward", params: { channel_id: public_channel.id }, as: :json
      end
      assert_hidden(users: [ @outsider ]) do
        post "/api/v1/messages/#{public_message.id}/forward", params: { channel_id: channel.id }, as: :json
      end
      assert_hidden(users: [ @stranger ]) do
        post "/api/v1/messages/#{message.id}/forward", params: { channel_id: channel.id }, as: :json
      end
    end
  end

  test "an organization owner can't delete messages in a DM they aren't in" do
    owner = create_user("audit-other-owner@example.com", "Other Owner")
    OrganizationMembership.create!(user: owner, organization: @organization, role: "owner")

    assert_hidden(users: [ owner ]) { delete message_path(@dm, @dm_message), as: :json }
  end

  test "non-members can't react, mark threads read or unread, or mute threads" do
    hidden_channels.each do |channel, message|
      assert_hidden { post message_path(channel, message, "reactions"), params: { emoji: "🎉" }, as: :json }
      assert_hidden { delete message_path(channel, message, "reactions/#{ERB::Util.url_encode("👍")}"), as: :json }
      assert_hidden { post message_path(channel, message, "mark_read"), as: :json }
      assert_hidden { post message_path(channel, message, "mark_unread"), as: :json }
      assert_hidden { patch message_path(channel, message, "thread/mute"), as: :json }
    end
  end

  test "members still read their private channel" do
    log_in_as @member
    get "/api/v1/channels/#{@private_channel.id}/messages", as: :json
    assert_response :success
    assert_includes response.body, "secret"

    get message_path(@private_channel, @private_message, "thread"), as: :json
    assert_response :success
    assert_includes response.body, "secret reply"
  end

  # --- Polls ------------------------------------------------------------------

  test "non-members can't create or vote in polls of private channels and DMs" do
    hidden_channels.each do |channel, _|
      poll_message = Message.new(user: @user, channel: channel, content: "<div>📊 Poll: secret?</div>")
      poll_message.poll = Poll.build_from(question: "secret?", option_texts: %w[Yes No])
      poll_message.save!
      poll = poll_message.poll

      assert_hidden do
        post "/api/v1/channels/#{channel.id}/polls", params: { poll: { question: "Q?", options: %w[A B] } }, as: :json
      end
      assert_hidden do
        post "/api/v1/channels/#{channel.id}/polls/#{poll.id}/vote", params: { option_id: poll.options.first.id }, as: :json
      end
    end
  end

  # --- Channels ---------------------------------------------------------------

  test "channel details and member lists of private channels and DMs are hidden" do
    [ @private_channel, @dm ].each do |channel|
      assert_hidden { get "/api/v1/channels/#{channel.id}", as: :json }
      assert_hidden { get "/api/v1/channels/#{channel.id}/members", as: :json }
      assert_not_includes response.body, @member.email
    end
  end

  test "non-members can't add themselves to a private channel or DM, or rename it" do
    [ @private_channel, @dm ].each do |channel|
      assert_hidden do
        patch "/api/v1/channels/#{channel.id}", params: { member_ids: [ @outsider.id ], channel: { name: "pwned" } }, as: :json
      end
      assert_not @outsider.channel_memberships.exists?(channel: channel)
    end
  end

  test "non-members can't archive, unarchive, delete, leave, mute or star a private channel or DM" do
    owner = create_user("audit-org-owner@example.com", "Org Owner")
    OrganizationMembership.create!(user: owner, organization: @organization, role: "owner")
    users = [ @outsider, @stranger, owner ]

    [ @private_channel, @dm ].each do |channel|
      assert_hidden(users: users) { patch "/api/v1/channels/#{channel.id}/archive", as: :json }
      assert_hidden(users: users) { delete "/api/v1/channels/#{channel.id}", as: :json }
      assert_hidden(users: users) { delete "/api/v1/channels/#{channel.id}/leave", as: :json }
      assert_hidden(users: users) { patch "/api/v1/channels/#{channel.id}/toggle_mute", as: :json }
      assert_hidden(users: users) { patch "/api/v1/channels/#{channel.id}/star", params: { starred: true }, as: :json }
      assert_hidden(users: users) { patch "/api/v1/channels/#{channel.id}/sidebar_section", params: { sidebar_section_id: nil }, as: :json }
    end

    @private_channel.update_column(:archived_at, Time.current)
    assert_hidden(users: users) { patch "/api/v1/channels/#{@private_channel.id}/unarchive", as: :json }
  end

  test "unarchive needs the same permission as archive" do
    channel = create_channel("audit-archived")
    ChannelMembership.create!(user: @outsider, channel: channel)
    channel.update!(archived_at: Time.current)

    log_in_as @outsider
    patch "/api/v1/channels/#{channel.id}/unarchive", as: :json
    assert_response :forbidden
    assert channel.reload.archived?

    log_in_as @user
    patch "/api/v1/channels/#{channel.id}/unarchive", as: :json
    assert_response :success
    assert_not channel.reload.archived?
  end

  # --- Files ------------------------------------------------------------------

  # A composer upload: stored under the organization's files area, with its uploader
  def upload_file(organization: @organization, uploaded_by: @user)
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("secret file"), filename: "notes.txt",
      content_type: "text/plain", key: "organizations/#{organization.id}/files/#{SecureRandom.alphanumeric(28)}.txt",
      metadata: { uploaded_by_id: uploaded_by.id })
  end

  def embed(blob, channel)
    Message.create!(user: @user, channel: channel,
      content: %(<div>file</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
  end

  test "files of another organization are hidden from the files endpoints" do
    blob = upload_file(organization: @other_organization)

    log_in_as @outsider
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :not_found

    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "the unused files API is gone" do
    blob = upload_file

    log_in_as @user
    post "/api/v1/organizations/#{@organization.id}/files",
      params: { file: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    assert_response :not_found
    get "/api/v1/organizations/#{@organization.id}/files/download", params: { id: blob.id }, as: :json
    assert_response :not_found
    delete "/api/v1/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "files embedded in a private channel or DM are hidden from non-members" do
    [ @private_channel, @dm ].each do |channel|
      blob = upload_file
      embed(blob, channel)

      assert_hidden do
        get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
      end
    end
  end

  test "nobody can delete a file that is already in a message" do
    blob = upload_file
    embed(blob, @private_channel)

    [ @outsider, @member, @user ].each do |user|
      log_in_as user
      delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
      assert_response :not_found
    end
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "a pending upload can still be removed from the composer" do
    log_in_as @user
    blob = upload_file

    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :success
    assert_not ActiveStorage::Blob.exists?(blob.id)
  end

  test "channel members can still download an embedded file" do
    blob = upload_file
    embed(blob, @private_channel)

    log_in_as @member
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :success
    assert response.parsed_body["url"].present?
  end

  # --- Organizations ----------------------------------------------------------

  test "another organization is hidden from the organizations API" do
    log_in_as @outsider
    other_name = @other_organization.name

    get "/api/v1/organizations/#{@other_organization.id}", as: :json
    assert_response :not_found
    assert_not_includes response.body, other_name

    patch "/api/v1/organizations/#{@other_organization.id}/switch", as: :json
    assert_response :not_found
    assert_not_equal @other_organization.id, session[:current_organization_id]

    get "/api/v1/organizations/#{@other_organization.id}/members", as: :json
    assert_response :not_found

    post "/api/v1/organizations/#{@other_organization.id}/icon",
      params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    assert_response :not_found
    assert_not @other_organization.reload.icon.attached?
  end

  test "switching to another organization on the web endpoint is not found" do
    log_in_as @outsider
    other_name = @other_organization.name

    patch "/organizations/#{@other_organization.id}/switch", as: :json
    assert_response :not_found
    assert_not_includes response.body, other_name
    assert_not_equal @other_organization.id, session[:current_organization_id]

    patch "/organizations/#{@other_organization.id}/switch"
    assert_response :redirect
    assert_not_equal @other_organization.id, session[:current_organization_id]
  end

  test "only owners can change the organization icon" do
    log_in_as @outsider
    post "/api/v1/organizations/#{@organization.id}/icon",
      params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    assert_response :forbidden
    assert_not @organization.reload.icon.attached?
  end

  # --- Incoming webhooks (PCORE-229) -------------------------------------------

  test "only owners of the organization manage its incoming webhooks" do
    channel = create_channel("audit-hooks")
    ChannelMembership.create!(user: @user, channel: channel)
    webhook = IncomingWebhook.new(organization: @organization, channel: channel, created_by: @user, name: "Audit hook")
    webhook.generate_token
    webhook.save!

    log_in_as @member
    get "/api/v1/incoming_webhooks", as: :json
    assert_response :forbidden
    delete "/api/v1/incoming_webhooks/#{webhook.id}", as: :json
    assert_response :forbidden

    log_in_as @stranger
    delete "/api/v1/incoming_webhooks/#{webhook.id}", as: :json
    assert_response :not_found
    post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "X", channel_id: @private_channel.id } }, as: :json
    assert_response :unprocessable_entity
    assert_not IncomingWebhook.exists?(channel_id: @private_channel.id)
    assert IncomingWebhook.exists?(webhook.id)
  end

  test "an owner can't point a webhook at a private channel or DM they aren't in" do
    owner = create_user("audit-hook-owner@example.com", "Hook Owner")
    OrganizationMembership.create!(user: owner, organization: @organization, role: "owner")
    log_in_as owner

    [ @private_channel, @dm ].each do |channel|
      post "/api/v1/incoming_webhooks", params: { incoming_webhook: { name: "X", channel_id: channel.id } }, as: :json
      assert_response :unprocessable_entity
    end
    assert_equal 0, IncomingWebhook.count
  end

  test "the webhook endpoint needs a valid token, not a session" do
    log_in_as @user
    assert_no_difference "Message.count" do
      post "/hooks/#{@private_channel.id}", params: { text: "hi" }, as: :json
    end
    assert_response :not_found
  end
end
