require "test_helper"
require "minitest/mock"

# "Bo joined #General" (PCORE-528): joining the organization or a channel
# posts a system line in each channel entered. Everyone sees it live, but it
# counts as no unread or mention, sends no push, is never searched and takes
# no replies, reactions, pins, saves or edits. Owners turn it off.
class JoinMessagesTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  setup do
    @created_objects = []
    @user = create_user("join-owner@example.com", "Owner Olga")
    @organization = create_organization("Join Org")
    @general = @organization.channels.find_by!(name: "General")
    @design = create_channel("design")
    ChannelMembership.create!(user: @user, channel: @design)
    @bo = create_user("join-bo@example.com", "Bo")
  end

  def join_link
    @organization.join_links.create!(created_by: @user, expires_at: 7.days.from_now)
  end

  def join_lines(channel = nil)
    scope = Message.where(kind: Message::SYSTEM_JOIN_KIND)
    channel ? scope.where(channel: channel) : scope
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the
  # block. The joiner's welcome DM is WelcomeMessagesTest's.
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    WelcomeMessages.stub(:post_member_joined, nil) do
      NotificationBroadcaster.stub(:deliver, recorder) { yield }
    end
    deliveries
  end

  test "a message is a written message unless the app posted it" do
    message = Message.create!(user: @user, channel: @general, content: "Hi")

    assert_equal "message", message.kind
    assert_not message.system?
    assert_includes Message.written, message
    assert_not Message.new(user: @user, channel: @general, content: "x", kind: "other").valid?
  end

  test "joining through an invite link posts the line in General, live, counting nothing" do
    owner_membership = @general.channel_memberships.find_by!(user: @user)
    owner_membership.update!(last_read_at: 1.minute.ago, unread_count: 0)
    log_in_as @bo

    deliveries = record_deliveries do
      assert_no_enqueued_jobs(only: WebPushJob) do
        post "/join/#{join_link.token}", as: :json
      end
    end
    assert_response :success

    line = join_lines(@general).sole
    assert_equal "Bo joined #General", line.plain_text
    assert_equal @bo, line.user
    assert_nil line.thread_root_id
    # Nobody's badge or mention count moves, and the sidebar order stays
    assert_equal 0, owner_membership.reload.unread_count
    assert_nil @general.reload.last_message_at
    assert_equal 0, line.mentions.count

    owner_payloads = deliveries.select { |user_id, _| user_id == @user.id }.map(&:last)
    system = owner_payloads.find { |payload| payload[:type] == "system_message" }
    assert system, "the owner gets the line live"
    assert_equal @general.id, system[:channel_id]
    assert_equal "system_join", system[:message][:kind]
    assert_includes owner_payloads.map { |payload| payload[:type] }, "members_changed"
    assert_equal @organization.id, owner_payloads.find { |payload| payload[:type] == "members_changed" }[:organization_id]
    types = deliveries.map { |_, payload| payload[:type] }
    assert_empty types & %w[new_message mention own_message unread_counts]
  end

  test "an accepted invitation posts the line in each channel the guest was invited to" do
    invitation = @organization.organization_invitations.create!(email: @bo.email, invited_by: @user,
      role: "guest", channel_ids: [ @design.id ])

    assert invitation.accept!(@bo)

    assert_equal [ "Bo joined #design" ], join_lines.pluck(:plain_text)
    assert_equal @design.id, join_lines.sole.channel_id
  end

  test "an accepted invitation posts the line in General and the default channels" do
    @design.update!(default_for_new_members: true)
    invitation = @organization.organization_invitations.create!(email: @bo.email, invited_by: @user)

    assert invitation.accept!(@bo)

    assert_equal [ "Bo joined #General", "Bo joined #design" ].sort, join_lines.pluck(:plain_text).sort
  end

  test "with join messages off nothing is posted, but the Members page still hears of it" do
    @organization.update!(join_messages_enabled: false)
    log_in_as @bo

    deliveries = record_deliveries { post "/join/#{join_link.token}", as: :json }

    assert_response :success
    assert_empty join_lines
    # Bo's own tabs and devices refetch their organizations (PCORE-651), and
    # every member's "@" suggestions their members: one push for the
    # organization and General together (PCORE-652)
    assert_equal [ [ @user.id, "members_changed" ], [ @bo.id, "organizations_changed" ],
                   [ @user.id, "organization_members_changed" ], [ @bo.id, "organization_members_changed" ] ].sort,
      deliveries.map { |user_id, payload| [ user_id, payload[:type] ] }.sort
  end

  test "joining a public channel posts the line once" do
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    log_in_as @bo
    session[:current_organization_id] = @organization.id

    post "/api/v1/channels/#{@design.id}/join", as: :json
    assert_response :success
    post "/api/v1/channels/#{@design.id}/join", as: :json
    assert_response :success

    assert_equal [ "Bo joined #design" ], join_lines(@design).pluck(:plain_text)
  end

  test "Add people posts a line per person added, and none for a DM or an archived channel" do
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    cy = create_user("join-cy@example.com", "Cy")
    OrganizationMembership.create!(user: cy, organization: @organization, role: "member")
    log_in_as @user

    patch "/api/v1/channels/#{@design.id}", params: { member_ids: [ @bo.id, cy.id ] }, as: :json
    assert_response :success
    assert_equal [ "Bo joined #design", "Cy joined #design" ], join_lines(@design).order(:id).pluck(:plain_text)

    dm = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    assert_empty JoinMessages.post(user: @bo, channels: [ dm ])
    @design.update!(archived_at: Time.current)
    assert_empty JoinMessages.post(user: cy, channels: [ @design ])
  end

  test "a system line is left out of search, unread and Mark unread counts" do
    line = JoinMessages.post(user: @bo, channels: [ @general ]).sole
    Message.create!(user: @bo, channel: @general, content: "Bo joined the fun")

    results = Message.search("joined", user: @user, organization: @organization)
    assert_equal [ "Bo joined the fun" ], results.map(&:plain_text)

    membership = @general.channel_memberships.find_by!(user: @user)
    membership.mark_unread_from!(line)
    assert_equal 2, membership.reload.unread_count, "the line and the message after it"
  end

  test "a system line takes no edit, reaction, reply, pin, save, forward or reminder" do
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    @general.channel_memberships.find_or_create_by!(user: @bo)
    line = JoinMessages.post(user: @bo, channels: [ @general ]).sole
    log_in_as @bo
    session[:current_organization_id] = @organization.id
    base = "/api/v1/channels/#{@general.id}/messages/#{line.id}"

    patch base, params: { message: { content: "edited" } }, as: :json
    assert_response :unprocessable_entity
    post "#{base}/reactions", params: { emoji: "👍" }, as: :json
    assert_response :unprocessable_entity
    post "#{base}/replies", params: { message: { content: "reply" } }, as: :json
    assert_response :unprocessable_entity
    post "/api/v1/channels/#{@general.id}/pins", params: { message_id: line.id }, as: :json
    assert_response :not_found
    post "/api/v1/messages/#{line.id}/save", as: :json
    assert_response :not_found

    assert_equal "Bo joined #General", line.reload.plain_text
    assert_equal 0, line.replies.count
    assert_equal 0, line.reactions.count
  end

  test "messages JSON has kind, and a client can't set it" do
    JoinMessages.post(user: @user, channels: [ @design ])
    log_in_as @user
    session[:current_organization_id] = @organization.id

    post "/api/v1/channels/#{@design.id}/messages", params: { message: { content: "hello", kind: "system_join" } }, as: :json
    assert_response :success
    assert_equal "message", JSON.parse(response.body).dig("message", "kind")

    get "/api/v1/channels/#{@design.id}/messages", as: :json
    assert_response :success
    kinds = JSON.parse(response.body)["messages"].map { |message| message["kind"] }
    assert_equal [ "system_join", "message" ], kinds
  end

  test "owners turn join messages off in Settings → Details" do
    log_in_as @user

    patch "/organizations/#{@organization.id}/settings/details",
      params: { organization: { join_messages_enabled: false } }, as: :json

    assert_response :success
    assert_not @organization.reload.join_messages_enabled?
    assert_equal false, JSON.parse(response.body).dig("organization", "join_messages_enabled")
  end

  test "a bot joining gets no line" do
    bot_user = User.create!(name: "Helper", email: "join-bot@example.com", password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42", bot: true)

    assert_empty JoinMessages.post(user: bot_user, channels: [ @general ])
  end
end
