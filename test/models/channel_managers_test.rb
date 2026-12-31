require "test_helper"

# Slack's Channel Managers (PCORE-980): the creator is the first manager,
# and a manager has the creator's rights in that channel, whoever created
# it. A plain member has none of them; an organization owner has them all.
class ChannelManagersTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("managers-owner@example.com", "Owner")
    @organization = create_organization("Managers Org")
    @creator = add_person("managers-creator@example.com", "Creator")
    @manager = add_person("managers-manager@example.com", "Manager")
    @member = add_person("managers-member@example.com", "Member")
    @channel = Channel.create!(name: "design", organization: @organization, created_by: @creator, kind: :private_channel)
    [ @user, @creator, @manager, @member ].each { |person| ChannelMembership.create!(user: person, channel: @channel) }
    @channel.channel_memberships.find_by!(user: @manager).update!(manager: true)
    @channel = Channel.find(@channel.id)
  end

  def add_person(email, name, role: "member")
    person = create_user(email, name)
    OrganizationMembership.create!(user: person, organization: @organization, role: role)
    person
  end

  RIGHTS = %i[can_be_edited_by? can_be_renamed_by? members_removable_by? join_leave_messages_editable_by?
              can_be_archived_by? managers_editable_by? posting_restriction_editable_by? privacy_editable_by?].freeze

  test "the creator becomes the channel's first manager when they join it, and no one else does" do
    assert @channel.channel_memberships.find_by!(user: @creator).manager?
    assert_not @channel.channel_memberships.find_by!(user: @member).manager?
    assert_not @channel.channel_memberships.find_by!(user: @user).manager?
  end

  test "the creator, a manager and an owner have every manager right; a plain member none" do
    RIGHTS.each do |right|
      assert @channel.public_send(right, @creator), "creator: #{right}"
      assert @channel.public_send(right, @manager), "manager: #{right}"
      assert @channel.public_send(right, @user), "owner: #{right}"
      assert_not @channel.public_send(right, @member), "member: #{right}"
    end
  end

  test "a creator removed as manager loses the rights, as in Slack" do
    @channel.channel_memberships.find_by!(user: @creator).update!(manager: false)
    channel = Channel.find(@channel.id)

    RIGHTS.each { |right| assert_not channel.public_send(right, @creator), "creator: #{right}" }
  end

  test "deleting stays with owners and the creator" do
    assert @channel.can_be_deleted_by?(@creator)
    assert_not @channel.can_be_deleted_by?(@manager)
  end

  test "a manager who became a guest keeps none of the rights a guest can't have" do
    @organization.organization_memberships.find_by!(user: @manager).update!(role: "guest")

    %i[can_be_edited_by? members_removable_by? join_leave_messages_editable_by? managers_editable_by?
       posting_restriction_editable_by? privacy_editable_by?].each do |right|
      assert_not @channel.public_send(right, @manager), "guest: #{right}"
    end
  end

  test "a DM has no managers" do
    dm = Channel.find_or_create_dm([ @creator.id, @member.id ], @organization)
    dm.channel_memberships.update_all(manager: true)
    dm = Channel.find(dm.id)

    assert_not dm.managed_by?(@creator)
    assert_not dm.managers_editable_by?(@creator)
  end

  test "converting a group DM makes the person who converts it its manager" do
    dm = Channel.find_or_create_dm([ @creator.id, @manager.id, @member.id ], @organization)
    assert dm.convert_to_private_channel!(user: @member, name: "converted")

    assert_equal [ @member.id ], dm.channel_memberships.where(manager: true).pluck(:user_id)
  end
end
