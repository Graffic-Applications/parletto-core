require "test_helper"
require "minitest/mock"

# Live message events for private channels and DMs must reach only channel
# members. Public channels still go to the whole organization.
class BroadcastRecipientsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("broadcast-sender@example.com", "Broadcast Sender")
    @member = create_user("broadcast-member@example.com", "Broadcast Member")
    @outsider = create_user("broadcast-outsider@example.com", "Broadcast Outsider")
    @organization = create_organization("Broadcast Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")

    @public_channel = create_channel("broadcast-public")
    @private_channel = Channel.create!(name: "broadcast-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    @dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    [ @public_channel, @private_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    log_in_as @user
  end

  # Records [user_id, type] for every NotificationBroadcaster.deliver call in the block.
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload[:type] ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def recipients(deliveries, type)
    deliveries.select { |_, t| t == type }.map(&:first).uniq.sort
  end

  def post_message(channel, content = "Hello")
    Message.create!(user: @user, channel: channel, content: content)
  end

  def private_channels
    { "private channel" => @private_channel, "DM" => @dm }
  end

  test "Channel#broadcast_recipients is the organization for public channels and members otherwise" do
    assert_equal [ @user, @member, @outsider ].map(&:id).sort, @public_channel.broadcast_recipients.pluck(:id).sort
    assert_equal [ @user, @member ].map(&:id).sort, @private_channel.broadcast_recipients.pluck(:id).sort
    assert_equal [ @user, @member ].map(&:id).sort, @dm.broadcast_recipients.pluck(:id).sort
  end

  test "new messages and their unread counts reach only members of private channels and DMs" do
    private_channels.each do |label, channel|
      deliveries = record_deliveries do
        post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "secret" } }, as: :json
      end
      assert_response :success

      assert_equal [ @member.id ], recipients(deliveries, "new_message"), label
      assert_equal [ @user.id ], recipients(deliveries, "own_message"), label
      assert_equal [ @member.id ], recipients(deliveries, "unread_counts"), label
      assert_not_includes deliveries.map(&:first), @outsider.id, label
    end
  end

  test "mentions of a non-member in a private channel are not delivered to them" do
    deliveries = record_deliveries do
      post "/api/v1/channels/#{@private_channel.id}/messages",
        params: { message: { content: "hey @#{@outsider.name}" } }, as: :json
    end
    assert_response :success

    assert_not_includes deliveries.map(&:first), @outsider.id
  end

  test "new messages in public channels still reach the whole organization" do
    deliveries = record_deliveries do
      post "/api/v1/channels/#{@public_channel.id}/messages", params: { message: { content: "hi all" } }, as: :json
    end
    assert_response :success

    assert_equal [ @member.id, @outsider.id ].sort, recipients(deliveries, "new_message")
    assert_equal [ @user.id ], recipients(deliveries, "own_message")
  end

  test "edits reach only members of private channels and DMs" do
    private_channels.each do |label, channel|
      message = post_message(channel)
      deliveries = record_deliveries do
        patch "/api/v1/channels/#{channel.id}/messages/#{message.id}", params: { message: { content: "edited" } }, as: :json
      end
      assert_response :success

      assert_equal [ @user.id, @member.id ].sort, recipients(deliveries, "message_edit"), label
    end
  end

  test "edits in public channels still reach the whole organization" do
    message = post_message(@public_channel)
    deliveries = record_deliveries do
      patch "/api/v1/channels/#{@public_channel.id}/messages/#{message.id}", params: { message: { content: "edited" } }, as: :json
    end

    assert_equal [ @user.id, @member.id, @outsider.id ].sort, recipients(deliveries, "message_edit")
  end

  test "deletions reach only members of private channels and DMs" do
    private_channels.each do |label, channel|
      message = post_message(channel)
      deliveries = record_deliveries do
        delete "/api/v1/channels/#{channel.id}/messages/#{message.id}", as: :json
      end
      assert_response :success

      assert_equal [ @user.id, @member.id ].sort, recipients(deliveries, "message_delete"), label
    end
  end

  test "deletions in public channels still reach the whole organization" do
    message = post_message(@public_channel)
    deliveries = record_deliveries do
      delete "/api/v1/channels/#{@public_channel.id}/messages/#{message.id}", as: :json
    end

    assert_equal [ @user.id, @member.id, @outsider.id ].sort, recipients(deliveries, "message_delete")
  end

  test "reaction updates reach only members of private channels and DMs" do
    private_channels.each do |label, channel|
      message = post_message(channel)

      added = record_deliveries do
        post "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions", params: { emoji: "👍" }, as: :json
      end
      assert_response :success
      assert_equal [ @user.id, @member.id ].sort, recipients(added, "reaction_update"), label

      removed = record_deliveries do
        delete "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions/#{ERB::Util.url_encode("👍")}", as: :json
      end
      assert_response :success
      assert_equal [ @user.id, @member.id ].sort, recipients(removed, "reaction_update"), label
    end
  end

  test "reaction updates in public channels still reach the whole organization" do
    message = post_message(@public_channel)
    deliveries = record_deliveries do
      post "/api/v1/channels/#{@public_channel.id}/messages/#{message.id}/reactions", params: { emoji: "👍" }, as: :json
    end

    assert_equal [ @user.id, @member.id, @outsider.id ].sort, recipients(deliveries, "reaction_update")
  end

  test "thread replies skip participants who are no longer members of a private channel or DM" do
    private_channels.each do |label, channel|
      root = post_message(channel)
      # A participation left over from before the outsider lost access
      ThreadParticipation.create!(user: @outsider, root_message: root, muted: false)

      deliveries = record_deliveries do
        post "/api/v1/channels/#{channel.id}/messages/#{root.id}/replies", params: { message: { content: "secret reply" } }, as: :json
      end
      assert_response :success

      assert_includes deliveries.map(&:first), @member.id, label
      assert_not_includes deliveries.map(&:first), @outsider.id, label
    end
  end

  test "thread replies in public channels still reach participants who are not channel members" do
    root = post_message(@public_channel)
    # The outsider replied while still a member (PCORE-304: writing in the
    # thread is what makes a participant)
    Message.create!(user: @outsider, channel: @public_channel, thread_root: root, content: "earlier")
    ThreadParticipation.create!(user: @outsider, root_message: root, muted: false)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@public_channel.id}/messages/#{root.id}/replies", params: { message: { content: "reply" } }, as: :json
    end
    assert_response :success

    assert_equal [ @outsider.id ], recipients(deliveries, "thread_reply")
    assert_includes recipients(deliveries, "own_thread_reply"), @member.id
  end

  # --- Removed from the organization (PCORE-133) ------------------------------
  # Removal deletes only the organization membership; the removed user's
  # channel memberships stay, so they must not count as recipients.

  def remove_member_from_organization
    OrganizationMembership.find_by!(user: @member, organization: @organization).destroy!
  end

  def poll_message(channel)
    message = Message.new(user: @user, channel: channel, content: "<div>📊 Poll: Lunch?</div>")
    message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi])
    message.save!
    message
  end

  test "a member removed from the organization gets no message, edit, deletion, reaction or thread events" do
    remove_member_from_organization

    { "public channel" => @public_channel }.merge(private_channels).each do |label, channel|
      root = post_message(channel)
      ThreadParticipation.find_or_create_by!(user: @member, root_message: root) { |tp| tp.muted = false }
      deliveries = record_deliveries do
        post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "secret" } }, as: :json
        patch "/api/v1/channels/#{channel.id}/messages/#{root.id}", params: { message: { content: "edited" } }, as: :json
        post "/api/v1/channels/#{channel.id}/messages/#{root.id}/reactions", params: { emoji: "👍" }, as: :json
        post "/api/v1/channels/#{channel.id}/messages/#{root.id}/replies", params: { message: { content: "secret reply" } }, as: :json
        delete "/api/v1/channels/#{channel.id}/messages/#{root.id}", as: :json
      end
      assert_response :success

      assert_not_includes deliveries.map(&:first), @member.id, label
    end
  end

  test "poll updates skip a channel member removed from the organization" do
    { "public channel" => @public_channel }.merge(private_channels).each do |label, channel|
      message = poll_message(channel)
      option = message.poll.options.first

      deliveries = record_deliveries do
        post "/api/v1/channels/#{channel.id}/polls/#{message.poll.id}/vote", params: { option_id: option.id }, as: :json
      end
      assert_response :success
      assert_includes recipients(deliveries, "poll_update"), @member.id, label
    end

    remove_member_from_organization

    { "public channel" => @public_channel }.merge(private_channels).each do |label, channel|
      message = poll_message(channel)
      option = message.poll.options.first

      deliveries = record_deliveries do
        post "/api/v1/channels/#{channel.id}/polls/#{message.poll.id}/vote", params: { option_id: option.id }, as: :json
      end
      assert_response :success
      assert_equal [ @user.id ], recipients(deliveries, "poll_update"), label
    end
  end

  test "unread counts sent to a user leave out the organizations they were removed from" do
    other_organization = Organization.create!(name: "Broadcast Other Org")
    OrganizationMembership.create!(user: @member, organization: other_organization, role: "member")
    other_general = other_organization.channels.find_by!(name: "General")
    ChannelMembership.find_by!(user: @member, channel: @private_channel).update!(unread_count: 3)

    assert_includes @member.unread_counts_for_channels.keys, @private_channel.id
    assert_includes @member.unread_counts_for_organizations.keys, @organization.id

    remove_member_from_organization
    @member.reload

    assert_equal [ other_general.id ], @member.unread_counts_for_channels.keys
    assert_equal [ other_organization.id ], @member.unread_counts_for_organizations.keys
  end
end
