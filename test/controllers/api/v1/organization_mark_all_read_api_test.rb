require "test_helper"
require "minitest/mock"

# One action clears every unread channel, DM and thread badge the
# current user has in an organization.
class Api::V1::OrganizationMarkAllReadApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("mark-all-owner@example.com", "Owner")
    @organization = create_organization("Mark All Org")
    @other = create_user("mark-all-other@example.com", "Other")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @channel = create_channel("random")
    @channel.channel_memberships.find_or_create_by!(user: @user)
    @channel.channel_memberships.create!(user: @other)
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")

    @long_ago = 2.days.ago.change(usec: 0)
    [ @channel, @dm, @organization.channels.find_by(name: "General") ].each do |channel|
      ChannelMembership.where(channel: channel)
        .update_all(unread_count: 4, last_read_at: @long_ago)
    end
    @thread = ThreadParticipation.create!(user: @user, root_message: @root, unread_count: 2, last_read_at: @long_ago)
    @others_thread = ThreadParticipation.create!(user: @other, root_message: @root, unread_count: 2, last_read_at: @long_ago)

    # Another organization the user belongs to keeps its badges
    @second_org = Organization.create!(name: "Second Org")
    OrganizationMembership.create!(user: @user, organization: @second_org, role: "member")
    @second_general = @second_org.channels.find_by(name: "General")
    @second_general.channel_memberships.find_or_create_by!(user: @user)
      .update_columns(unread_count: 3, last_read_at: @long_ago)
    @second_root = Message.create!(user: @user, channel: @second_general, content: "<div>Elsewhere</div>")
    @second_thread = ThreadParticipation.create!(user: @user, root_message: @second_root, unread_count: 1, last_read_at: @long_ago)
  end

  def mark_all_read(organization = @organization)
    post mark_all_read_api_v1_organization_path(organization), as: :json
  end

  test "clears the user's channel, DM and thread unreads in that organization only" do
    log_in_as(@user)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      mark_all_read
    end

    assert_response :no_content
    assert_equal 3, @user.channel_memberships.where(channel: @organization.channels).count
    @user.channel_memberships.where(channel: @organization.channels).each do |membership|
      assert_equal 0, membership.unread_count, "#{membership.channel.name} still unread"
      assert membership.last_read_at > @long_ago
    end
    assert_equal 0, @thread.reload.unread_count
    assert @thread.last_read_at > @long_ago

    # Another user's rows and another organization's rows are untouched
    ChannelMembership.where(user: @other, channel: [ @channel, @dm ]).each do |membership|
      assert_equal 4, membership.unread_count
      assert_equal @long_ago, membership.last_read_at
    end
    assert_equal 2, @others_thread.reload.unread_count
    second_membership = @second_general.channel_memberships.find_by(user: @user)
    assert_equal 3, second_membership.unread_count
    assert_equal @long_ago, second_membership.last_read_at
    assert_equal 1, @second_thread.reload.unread_count

    # The new counts go to the user's tabs, the same payload as one channel's
    # mark_read, and then the organization's notifications close (PCORE-617)
    assert_equal [ @user ], broadcasts.map { |broadcast| broadcast[:user] }.uniq
    assert_equal %w[unread_counts notifications_read], broadcasts.map { |broadcast| broadcast[:payload][:type] }
    assert_equal @organization.id, broadcasts.last[:payload][:organization_id]
    payload = broadcasts.first[:payload]
    assert_equal 0, payload[:counts][@dm.id]
    assert_equal 0, payload[:organization_counts][@organization.id]
    assert_equal 3, payload[:organization_counts][@second_org.id]
  end

  test "unauthenticated is a 401" do
    mark_all_read
    assert_response :unauthorized
    assert_equal 2, @thread.reload.unread_count
  end

  test "a non-member gets a 404 and nothing changes" do
    outsider = create_user("mark-all-outsider@example.com", "Outsider")
    log_in_as(outsider)
    mark_all_read

    assert_response :not_found
    assert_equal 4, @channel.channel_memberships.find_by(user: @user).unread_count
  end
end
