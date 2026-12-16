require "test_helper"
require "minitest/mock"

# Everyone who can see a channel is told when people join it, not only when
# someone is removed, so their "@" suggestions and Members list refetch
# (PCORE-652). Adding several people in one request is one push.
class ChannelMembersChangedTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @user = create_user("members-changed-ada@example.com", "Ada")
    @organization = create_organization("Members Changed Org")
    @design = Channel.create!(name: "design", organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @design)
    @bo, @cy, @di = %w[Bo Cy Di].map do |name|
      person = create_user("members-changed-#{name.downcase}@example.com", name)
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      person
    end
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def members_changed(deliveries, user)
    deliveries.select { |user_id, payload| user_id == user.id && payload[:type] == "channel_members_changed" }.map(&:last)
  end

  test "adding people sends one members change to everyone who can see the channel, ids only" do
    log_in_as @user

    deliveries = record_deliveries do
      patch "/api/v1/channels/#{@design.id}", params: { member_ids: [ @bo.id, @cy.id ] }, as: :json
    end

    assert_response :success
    expected = { type: "channel_members_changed", channel_id: @design.id, organization_id: @organization.id }
    assert_equal [ expected ], members_changed(deliveries, @user)
    # Di isn't in it, but sees the public channel and could mention them
    assert_equal [ expected ], members_changed(deliveries, @di)
  end

  test "joining a channel tells the people already in it" do
    log_in_as @bo

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@design.id}/join", as: :json
    end

    assert_response :success
    assert_equal 1, members_changed(deliveries, @user).size
  end

  test "creating a channel with members tells them once" do
    log_in_as @user

    deliveries = record_deliveries do
      post "/api/v1/channels", params: { channel: { name: "launch", private: "1" }, member_ids: [ @bo.id, @cy.id ] }, as: :json
    end

    assert_response :success
    assert_equal 1, members_changed(deliveries, @bo).size
    assert_empty members_changed(deliveries, @di)
  end
end
