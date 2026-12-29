require "test_helper"
require "minitest/mock"

# "Convert to a private channel" on a group DM (PCORE-842), Slack's
# group-DM conversion: any person in a group DM of three or more turns it
# into a private channel with a name. The same record, so everyone, every
# message, pin and read point stays, and every member's sidebar moves it
# from Direct messages to Channels.
class ChannelConvertToChannelTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  setup do
    @created_objects = []
    @user = create_user("convert-ana@example.com", "Ana")
    @organization = create_organization("Convert Org")
    @bo = create_user("convert-bo@example.com", "Bo")
    @cy = create_user("convert-cy@example.com", "Cy")
    @di = create_user("convert-di@example.com", "Di")
    [ @bo, @cy, @di ].each { |user| OrganizationMembership.create!(user: user, organization: @organization, role: "member") }
    @group = Channel.find_or_create_dm([ @user.id, @bo.id, @cy.id ], @organization)
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def convert(channel = @group, name: "launch plans", **options)
    post "/api/v1/channels/#{channel.id}/convert_to_channel", params: { name: name }, as: :json, **options
  end

  test "a member converts it: members, messages, pins, reactions and read state stay" do
    first = Message.create!(channel: @group, user: @bo, content: "first plan")
    second = Message.create!(channel: @group, user: @cy, content: "second plan")
    Reaction.create!(message: first, user: @user, emoji: "👍")
    Pin.create!(channel: @group, message: first, pinned_by: @bo)
    ana, bo, cy = [ @user, @bo, @cy ].map { |user| @group.channel_memberships.find_by!(user: user) }
    ana.update!(last_read_at: second.created_at, unread_count: 0, notification_level: "mentions")
    bo.update!(last_read_at: first.created_at, unread_count: 1, starred_at: Time.current)
    cy.update!(closed_at: Time.current, unread_count: 2)

    sign_in @user
    assert_difference -> { AuditEvent.where(action: "channel_converted").count }, 1 do
      convert
    end

    assert_response :success
    body = response.parsed_body
    assert_equal "private_channel", body.dig("channel", "kind")
    assert_equal "launch plans", body.dig("channel", "name")
    assert_equal "/channels/#{@group.id}", body["redirect_url"]

    @group.reload
    assert @group.private_channel?
    assert_equal "launch plans", @group.name
    assert_equal @user, @group.created_by
    assert_equal [ @user.id, @bo.id, @cy.id ].sort, @group.users.pluck(:id).sort
    assert_equal [ first.id, second.id ], @group.messages.where(kind: Message::MESSAGE_KIND).order(:id).pluck(:id)
    assert_equal [ first.id ], @group.pins.pluck(:message_id)
    assert_equal [ "👍" ], first.reactions.pluck(:emoji)

    assert_equal [ second.created_at.to_i, 0, "mentions" ], ana.reload.then { |m| [ m.last_read_at.to_i, m.unread_count, m.notification_level ] }
    assert_equal [ first.created_at.to_i, 1 ], bo.reload.then { |m| [ m.last_read_at.to_i, m.unread_count ] }
    assert bo.starred_at.present?
    # Closed as a DM (PCORE-827), listed as a channel for Cy too
    assert_nil cy.reload.closed_at
    assert_equal 2, cy.unread_count

    line = @group.messages.find_by!(kind: Message::SYSTEM_CONVERTED_KIND)
    assert_equal "Ana converted this group message to #launch plans", line.content.to_plain_text
    event = AuditEvent.where(action: "channel_converted").last
    assert_equal({ "name" => "launch plans", "private" => true }, event.metadata)
    assert_equal @group, event.target
  end

  test "it moves from Direct messages to Channels in every member's lists" do
    sign_in @bo
    get "/api/v1/channels/direct_messages", as: :json
    assert_includes response.parsed_body["channels"].map { |c| c["id"] }, @group.id

    sign_in @user
    convert
    assert_response :success

    sign_in @bo
    get "/api/v1/channels/direct_messages", as: :json
    assert_not_includes response.parsed_body["channels"].map { |c| c["id"] }, @group.id
    get "/api/v1/channels", as: :json
    channel = response.parsed_body["channels"].find { |c| c["id"] == @group.id }
    assert_equal "launch plans", channel["name"]
    assert_equal "private_channel", channel["kind"]
    get "/api/v1/channels/#{@group.id}/messages", as: :json
    assert_response :success
  end

  test "the push reaches its members only" do
    sign_in @user
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] if payload[:type] == "channel_converted" }

    NotificationBroadcaster.stub(:deliver, recorder) { perform_enqueued_jobs { convert } }

    assert_response :success
    assert_equal [ @user.id, @bo.id, @cy.id ].sort, deliveries.map(&:first).sort
    payload = deliveries.first.last
    assert_equal({ type: "channel_converted", channel_id: @group.id, channel_name: "launch plans",
                   channel_kind: "private_channel", organization_id: @organization.id, converted_by: "Ana" }, payload)
  end

  test "an optional description becomes the topic" do
    sign_in @user
    post "/api/v1/channels/#{@group.id}/convert_to_channel", params: { name: "launch", description: "Ship it" }, as: :json

    assert_response :success
    assert_equal "Ship it", @group.reload.description
  end

  test "the channel page offers it in a group DM, not a 1:1 or a channel" do
    pair = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    general = @organization.channels.find_by!(name: "General")
    sign_in @user

    get "/api/v1/channels/#{@group.id}", as: :json
    assert_equal true, response.parsed_body.dig("channel", "can_convert_to_channel")
    get "/api/v1/channels/#{pair.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_convert_to_channel")
    get "/api/v1/channels/#{general.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_convert_to_channel")
  end

  test "a 1:1 DM, a self-DM, a channel and an archived DM are refused with the reason" do
    sign_in @user
    pair = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    convert(pair)
    assert_response :unprocessable_entity
    assert_equal [ "Convert a group message with at least three people" ], response.parsed_body["errors"]

    convert(Channel.find_or_create_dm([ @user.id ], @organization))
    assert_response :unprocessable_entity

    general = @organization.channels.find_by!(name: "General")
    convert(general)
    assert_response :unprocessable_entity
    assert_equal [ "Only a group message can be converted to a channel" ], response.parsed_body["errors"]

    archived = Channel.find_or_create_dm([ @user.id, @bo.id, @di.id ], @organization)
    archived.update!(archived_at: Time.current)
    convert(archived)
    assert_response :unprocessable_entity

    assert pair.reload.dm?
    assert archived.reload.dm?
    assert_equal 0, Message.where(kind: Message::SYSTEM_CONVERTED_KIND).count
  end

  test "a taken or blank name is refused, and the DM stays a DM" do
    sign_in @user
    convert(name: "general")
    assert_response :unprocessable_entity
    assert_equal [ "Name is already used by another channel in this organization" ], response.parsed_body["errors"]

    convert(name: " ")
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Name can't be blank"

    @group.reload
    assert @group.dm?
    assert_nil @group.name
    assert_equal 0, AuditEvent.where(action: "channel_converted").count
  end

  test "someone outside it gets a 404, a guest and a bot a 403" do
    sign_in @di
    convert
    assert_response :not_found

    guest = create_user("convert-gil@example.com", "Gil")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    guest_group = Channel.find_or_create_dm([ @user.id, @bo.id, guest.id ], @organization)
    sign_in guest
    convert(guest_group)
    assert_response :forbidden
    get "/api/v1/channels/#{guest_group.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_convert_to_channel")

    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Convert bot")
    bot.save!
    ChannelMembership.create!(user: bot.user, channel: @group)
    convert(headers: { "Authorization" => "Bearer #{bot.token}" })
    assert_response :forbidden

    assert @group.reload.dm?
    assert guest_group.reload.dm?
  end

  test "a group DM with a bot in it is refused" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Group bot")
    bot.save!
    ChannelMembership.create!(user: bot.user, channel: @group)
    assert_equal "A conversation with a bot can't be converted to a channel", @group.convert_to_channel_error

    sign_in @user
    convert
    assert_response :unprocessable_entity
  end
end
