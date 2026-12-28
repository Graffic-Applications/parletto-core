require "test_helper"
require "minitest/mock"

# Channel details' "Change to a private channel" (PCORE-828), Slack's
# public → private conversion: organization owners only, one way, never
# General, a default channel, a DM or an archived channel. Afterwards it is
# like any private channel: its members keep it and its history, everyone
# else loses it from browse, search and links.
class ChannelMakePrivateTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  setup do
    @created_objects = []
    @user = create_user("mkpriv-owner@example.com", "Ana")
    @organization = create_organization("Make Private Org")
    @design = create_channel("design")
    ChannelMembership.create!(user: @user, channel: @design)
    @bo = create_user("mkpriv-bo@example.com", "Bo")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    ChannelMembership.create!(user: @bo, channel: @design)
    @cy = create_user("mkpriv-cy@example.com", "Cy")
    OrganizationMembership.create!(user: @cy, organization: @organization, role: "member")
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def make_private(channel = @design, value: true, **options)
    patch "/api/v1/channels/#{channel.id}", params: { channel: { private: value } }, as: :json, **options
  end

  test "an owner makes it private: saved, logged, a system line, and everyone who could see it hears" do
    sign_in @user
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] if payload[:type] == "channel_updated" }

    assert_difference -> { AuditEvent.where(action: "channel_updated").count }, 1 do
      NotificationBroadcaster.stub(:deliver, recorder) { perform_enqueued_jobs { make_private } }
    end

    assert_response :success
    assert_equal "private_channel", response.parsed_body.dig("channel", "kind")
    assert @design.reload.private_channel?
    event = AuditEvent.where(action: "channel_updated").last
    assert_equal({ "kind" => [ "public_channel", "private_channel" ] }, event.metadata["changes"])
    assert_equal true, event.metadata["private"]
    line = @design.messages.find_by!(kind: Message::SYSTEM_PRIVATE_KIND)
    assert_equal "Ana made this channel private", line.content.to_plain_text

    # Cy, outside it, hears too, so browse, search and an open copy drop it
    assert_equal [ @user.id, @bo.id, @cy.id ].sort, deliveries.map(&:first).sort
    assert deliveries.all? { |_, payload| payload[:channel_kind] == "private_channel" }
  end

  test "a top-level private: true works too, as JSON params wrapping leaves it out of channel" do
    sign_in @user
    patch "/api/v1/channels/#{@design.id}", params: { private: true }, as: :json

    assert_response :success
    assert @design.reload.private_channel?
  end

  test "members keep it; a non-member loses its messages, search, the channel and joining" do
    Message.create!(channel: @design, user: @bo, content: "zanzibarquokka plans")
    sign_in @cy
    get "/api/v1/channels/#{@design.id}/messages", as: :json
    assert_response :success
    get "/api/v1/channels/search", params: { q: "design" }, as: :json
    assert_includes response.parsed_body["channels"].map { |c| c["id"] }, @design.id

    sign_in @user
    make_private
    assert_response :success

    sign_in @cy
    get "/api/v1/channels/#{@design.id}/messages", as: :json
    assert_response :not_found
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_response :not_found
    get api_v1_message_search_path(q: "zanzibarquokka"), as: :json
    assert_response :success
    assert_empty response.parsed_body["messages"]
    get "/api/v1/channels/search", params: { q: "design" }, as: :json
    assert_not_includes response.parsed_body["channels"].map { |c| c["id"] }, @design.id
    # The channel's link: its Join button no longer lets them in
    post "/api/v1/channels/#{@design.id}/join", as: :json
    assert_includes [ 403, 404 ], response.status
    assert_not @design.channel_memberships.exists?(user: @cy)

    sign_in @bo
    get "/api/v1/channels/#{@design.id}/messages", as: :json
    assert_response :success
    get api_v1_message_search_path(q: "zanzibarquokka"), as: :json
    assert_equal 1, response.parsed_body["messages"].size
  end

  test "a pending guest invitation to it adds the guest only if the inviter is still in it" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @bo,
      email: "mkpriv-guest@example.com", role: "guest", channel_ids: [ @design.id ])
    other = create_channel("other")
    stale = OrganizationInvitation.create!(organization: @organization, invited_by: @cy,
      email: "mkpriv-guest2@example.com", role: "guest", channel_ids: [ @design.id, other.id ])

    sign_in @user
    make_private
    assert_response :success

    guest = create_user("mkpriv-guest@example.com", "Gail")
    assert invitation.accept!(guest)
    assert @design.channel_memberships.exists?(user: guest)

    guest2 = create_user("mkpriv-guest2@example.com", "Gus")
    assert stale.accept!(guest2)
    assert_not @design.channel_memberships.exists?(user: guest2)
    assert other.channel_memberships.exists?(user: guest2)
  end

  test "the channel page tells an owner they can, and nobody else" do
    sign_in @user
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_equal true, response.parsed_body.dig("channel", "can_make_private")

    sign_in @bo
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_make_private")
  end

  test "a member, a guest or a bot can't, and nothing changes" do
    sign_in @bo
    make_private
    assert_response :forbidden

    guest = create_user("mkpriv-g@example.com", "Gil")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    ChannelMembership.create!(user: guest, channel: @design)
    sign_in guest
    make_private
    assert_response :forbidden

    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Private bot")
    bot.save!
    bot.user.ensure_membership_in(@design)
    make_private(headers: { "Authorization" => "Bearer #{bot.token}" })
    assert_response :forbidden
    patch "/api/v1/channels/#{@design.id}", params: { private: true },
      headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :forbidden
    assert_equal [ "A bot can only change a channel's description" ], response.parsed_body["errors"]

    assert @design.reload.public_channel?
    assert_equal 0, @design.messages.where(kind: Message::SYSTEM_PRIVATE_KIND).count
  end

  test "General, a default channel, an archived one, a DM, a private one and private: false are refused" do
    sign_in @user
    general = @organization.channels.find_by!(name: "General")
    make_private(general)
    assert_response :unprocessable_entity
    assert_equal [ "The General channel can't be made private" ], response.parsed_body["errors"]

    @design.update!(default_for_new_members: true)
    make_private
    assert_response :unprocessable_entity
    @design.update!(default_for_new_members: false)

    make_private(value: false)
    assert_response :unprocessable_entity
    assert_equal [ "A channel can't be made public" ], response.parsed_body["errors"]

    @design.update!(archived_at: Time.current)
    make_private
    assert_response :unprocessable_entity
    @design.update!(archived_at: nil)
    assert @design.reload.public_channel?

    hidden_channel = Channel.create!(name: "hidden", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << hidden_channel
    ChannelMembership.create!(user: @user, channel: hidden_channel)
    make_private(hidden_channel)
    assert_response :unprocessable_entity
    make_private(hidden_channel, value: false)
    assert_response :unprocessable_entity
    assert hidden_channel.reload.private_channel?

    dm = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    make_private(dm)
    assert_response :unprocessable_entity
    assert dm.reload.dm?
  end

  test "a large organization hears it from the fan-out job, non-members included" do
    sign_in @user
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << user.id if payload[:type] == "channel_updated" }

    MessageNotificationService.stub(:inline_recipient_limit, 1) do
      assert_enqueued_with(job: ChannelFanoutJob) { make_private }
      NotificationBroadcaster.stub(:deliver, recorder) { perform_enqueued_jobs(only: ChannelFanoutJob) }
    end

    assert_response :success
    assert_includes deliveries, @cy.id
  end
end
