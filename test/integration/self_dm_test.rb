require "test_helper"
require "minitest/mock"

# A DM with yourself, Slack's notes to self (PCORE-730): one per person per
# organization, opened through the DM endpoints with only yourself, named
# "<Name> (you)". What you post there is never unread, never notifies and
# never pushes.
class SelfDmTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("self-dm@example.com", "Ana Self")
    @other = create_user("self-dm-other@example.com", "Bo Other")
    @organization = create_organization("Self DM Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    log_in_as @user
  end

  def self_dms
    @organization.channels.where(self_dm_user_id: @user.id)
  end

  test "find_or_create_dm with one member makes one self-DM, idempotently" do
    dm = Channel.find_or_create_dm([ @user.id ], @organization)

    assert dm.dm?
    assert dm.self_dm?
    assert_equal [ @user.id ], dm.channel_memberships.pluck(:user_id)
    assert_equal dm, Channel.find_or_create_dm([ @user.id, @user.id ], @organization)
    assert_equal dm, Channel.find_or_create_self_dm(@user.id, @organization)
    assert_equal 1, self_dms.count
    assert_not dm.system_dm?
    assert_equal [ @user ], dm.dm_others(@user).to_a
  end

  test "each person has their own, in each organization" do
    mine = Channel.find_or_create_self_dm(@user.id, @organization)
    theirs = Channel.find_or_create_self_dm(@other.id, @organization)
    other_org = Organization.create!(name: "Second Self DM Org")
    @created_objects << other_org

    assert_not_equal mine, theirs
    assert_not_equal mine, Channel.find_or_create_self_dm(@user.id, other_org)
  end

  test "the database refuses a second self-DM for the same person" do
    Channel.find_or_create_self_dm(@user.id, @organization)

    assert_raises(ActiveRecord::RecordNotUnique) do
      @organization.channels.create!(kind: :dm, self_dm_user_id: @user.id)
    end
  end

  test "a DM left with one member is not a self-DM" do
    # Bo left the organization, which took his DM membership with him
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    dm.channel_memberships.where(user: @other).destroy_all

    self_dm = Channel.find_or_create_dm([ @user.id ], @organization)
    assert_not_equal dm, self_dm
    assert_not dm.reload.self_dm?
  end

  test "create_dm with only yourself opens the self-DM, and check_existing_dm finds it" do
    get "/api/v1/channels/check_existing_dm", params: { member_ids: [ @user.id ] }, as: :json
    assert_equal false, response.parsed_body["exists"]

    assert_difference -> { self_dms.count }, 1 do
      post "/api/v1/channels/create_dm", params: { member_ids: [ @user.id ] }, as: :json
    end
    assert_response :success
    channel_id = response.parsed_body["channel_id"]
    assert_equal self_dms.sole.id, channel_id

    # Again, or with no one at all: the same one
    assert_no_difference -> { Channel.count } do
      post "/api/v1/channels/create_dm", params: { member_ids: [ @user.id ] }, as: :json
      assert_equal channel_id, response.parsed_body["channel_id"]
      post "/api/v1/channels/create_dm", params: { member_ids: [] }, as: :json
      assert_equal channel_id, response.parsed_body["channel_id"]
    end

    get "/api/v1/channels/check_existing_dm", params: { member_ids: [ @user.id ] }, as: :json
    assert_equal true, response.parsed_body["exists"]
    assert_equal channel_id, response.parsed_body["channel_id"]
  end

  test "a guest can open their self-DM" do
    guest = create_user("self-dm-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    log_in_as guest

    post "/api/v1/channels/create_dm", params: { member_ids: [ guest.id ] }, as: :json
    assert_response :success
    assert_equal @organization.channels.find_by(self_dm_user_id: guest.id).id, response.parsed_body["channel_id"]
  end

  test "it is named '<Name> (you)' in the sidebar, the switcher and the channel" do
    dm = Channel.find_or_create_self_dm(@user.id, @organization)

    get "/api/v1/channels/direct_messages", as: :json
    listed = response.parsed_body["channels"].find { |channel| channel["id"] == dm.id }
    assert_equal "Ana Self (you)", listed["name"]
    assert_equal [ @user.id ], listed["dm_user_ids"]
    assert_equal true, listed["self_dm"]

    get "/api/v1/channels/#{dm.id}", as: :json
    channel = response.parsed_body["channel"]
    assert_equal true, channel["self_dm"]
    assert_equal false, channel["system_dm"]
    assert_equal [ "Ana Self" ], channel["members"].map { |member| member["name"] }
    assert_equal 1, channel["member_count"]
    assert_equal false, channel["can_add_members"]
  end

  test "your own messages there are never unread, never notify and never push" do
    dm = Channel.find_or_create_self_dm(@user.id, @organization)
    PushSubscription.create!(user: @user, endpoint: "https://push.example.com/self-dm", p256dh: "k", auth: "a")

    deliveries = []
    message = NotificationBroadcaster.stub(:deliver, ->(user:, payload:) { deliveries << [ user.id, payload ] }) do
      MessageCreationService.create(params: { content: "Buy milk" }, user: @user, channel: dm, organization: @organization)
    end

    assert message.persisted?
    assert_equal 0, dm.channel_memberships.find_by(user: @user).unread_count
    assert_empty deliveries.select { |_, payload| %w[new_message mention].include?(payload[:type].to_s) }
    assert_empty WebPushJob.new.send(:recipients, message, [], Set.new)

    get "/api/v1/unreads", as: :json
    assert_response :success
    assert_not_includes response.body, "Buy milk"
  end

  test "search in:@ yourself finds it" do
    dm = Channel.find_or_create_self_dm(@user.id, @organization)
    MessageCreationService.create(params: { content: "parking spot 42" }, user: @user, channel: dm, organization: @organization)

    assert_equal [ dm.id ], Message.search_dms("Ana", user: @user, organization: @organization).pluck(:id)
  end

  test "an organization export and import keep it a self-DM" do
    dm = Channel.find_or_create_self_dm(@user.id, @organization)
    exported = OrganizationExport.new(organization: @organization, user: @user, base_url: "http://example.com").send(:channels_data).find { |channel| channel[:id] == dm.id }
    assert_equal true, exported[:self_dm]

    leftover = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    leftover.channel_memberships.where(user: @other).destroy_all
    exported_leftover = OrganizationExport.new(organization: @organization, user: @user, base_url: "http://example.com").send(:channels_data).find { |channel| channel[:id] == leftover.id }
    assert_nil exported_leftover[:self_dm]
  end
end
