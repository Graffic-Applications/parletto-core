require "test_helper"
require "minitest/mock"

# The "@" suggestions, the Members list and the user groups offered after
# "@" refetch when people join or leave a channel or the organization, or a
# group changes, instead of waiting for a reload (PCORE-652). Payloads carry
# ids only.
class MembershipBroadcastMembersTest < ActiveSupport::TestCase
  include ActionCable::TestHelper
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("members-broadcast-owner@example.com", "Owner")
    @organization = create_organization("Members Broadcast Org")
    @general = @organization.channels.find_by!(name: "General")
    @member = create_user("members-broadcast-member@example.com", "Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @newcomer = create_user("members-broadcast-newcomer@example.com", "Newcomer")
    @outsider = create_user("members-broadcast-outsider@example.com", "Outsider")
    clear_broadcasts
  end

  def clear_broadcasts
    pubsub_adapter.clear
  end

  def stream(user)
    NotificationsChannel.broadcasting_for(user)
  end

  def channel_changed(channel)
    { type: "channel_members_changed", channel_id: channel.id, organization_id: channel.organization_id }
  end

  def organization_changed
    { type: "organization_members_changed", organization_id: @organization.id }
  end

  def groups_changed
    { type: "user_groups_changed", organization_id: @organization.id }
  end

  def broadcasts_of(user, type)
    broadcasts(stream(user)).map { |json| ActiveSupport::JSON.decode(json) }.select { |payload| payload["type"] == type }
  end

  test "joining the organization tells every member, and General's members see them arrive" do
    assert_broadcast_on(stream(@user), organization_changed) do
      assert_broadcast_on(stream(@member), organization_changed) do
        assert_broadcast_on(stream(@member), channel_changed(@general)) do
          assert_no_broadcasts(stream(@outsider)) do
            OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")
          end
        end
      end
    end
  end

  test "leaving the organization or becoming a guest tells every member" do
    membership = OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")

    assert_broadcast_on(stream(@member), organization_changed) { membership.update!(role: "guest") }
    assert_broadcast_on(stream(@member), organization_changed) { membership.destroy! }
  end

  test "joining a public channel tells everyone who can see it, a private one only its members" do
    OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")
    public_channel = Channel.create!(name: "open", organization: @organization, created_by: @user)
    back_room = Channel.create!(name: "back-room", organization: @organization, created_by: @user, kind: :private_channel)
    ChannelMembership.create!(user: @user, channel: back_room)

    assert_broadcast_on(stream(@member), channel_changed(public_channel)) do
      ChannelMembership.create!(user: @newcomer, channel: public_channel)
    end

    clear_broadcasts
    ChannelMembership.create!(user: @newcomer, channel: back_room)
    assert_equal 1, broadcasts_of(@user, "channel_members_changed").size
    assert_empty broadcasts_of(@member, "channel_members_changed")
  end

  test "leaving a channel tells its members" do
    membership = ChannelMembership.find_by!(user: @member, channel: @general)

    assert_broadcast_on(stream(@user), channel_changed(@general)) { membership.destroy! }
  end

  test "nothing is sent before the commit, nor after a rollback" do
    assert_no_broadcasts(stream(@member)) do
      ActiveRecord::Base.transaction do
        OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")
        assert_no_broadcasts(stream(@member))
        raise ActiveRecord::Rollback
      end
    end
  end

  test "deleting a channel sends no members change for it" do
    channel = Channel.create!(name: "doomed", organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @member, channel: channel)
    clear_broadcasts

    channel.destroy!

    assert_empty broadcasts_of(@user, "channel_members_changed")
  end

  test "deleting the organization sends no members change, only organizations_changed" do
    @organization.destroy!

    assert_empty broadcasts_of(@member, "organization_members_changed")
    assert_empty broadcasts_of(@member, "channel_members_changed")
    assert_not_empty broadcasts_of(@member, "organizations_changed")
  end

  test "a batch sends one change per channel, and none for a channel whose organization changed" do
    channel = Channel.create!(name: "crowd", organization: @organization, created_by: @user)
    people = 3.times.map do |i|
      person = create_user("members-broadcast-crowd-#{i}@example.com", "Crowd #{i}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      person
    end
    clear_broadcasts

    MembershipBroadcast.batch do
      people.each { |person| ChannelMembership.create!(user: person, channel: channel) }
      assert_empty broadcasts_of(@member, "channel_members_changed")
    end
    assert_equal [ channel.id ], broadcasts_of(@member, "channel_members_changed").map { |payload| payload["channel_id"] }

    clear_broadcasts
    MembershipBroadcast.batch do
      OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")
      ChannelMembership.create!(user: @newcomer, channel: channel)
    end
    assert_equal 1, broadcasts_of(@member, "organization_members_changed").size
    assert_empty broadcasts_of(@member, "channel_members_changed")
  end

  test "a batch still sends what committed when the block raises" do
    assert_raises(RuntimeError) do
      MembershipBroadcast.batch do
        OrganizationMembership.create!(user: @newcomer, organization: @organization, role: "member")
        raise "boom"
      end
    end

    assert_equal 1, broadcasts_of(@member, "organization_members_changed").size
  end

  test "a large organization's change goes from OrganizationFanoutJob" do
    MessageNotificationService.stub(:inline_recipient_limit, 1) do
      assert_enqueued_with(job: OrganizationFanoutJob, args: [ @organization, organization_changed ]) do
        assert_no_broadcasts(stream(@member)) do
          MembershipBroadcast.organization_members_changed(@organization)
        end
      end
    end

    assert_broadcast_on(stream(@member), organization_changed) do
      perform_enqueued_jobs(only: OrganizationFanoutJob)
    end
  end

  test "creating, changing the members of and deleting a user group tells every member" do
    group = nil
    assert_broadcast_on(stream(@member), groups_changed) do
      group = @organization.user_groups.create!(handle: "design", name: "Design")
    end

    assert_broadcast_on(stream(@member), groups_changed) do
      UserGroup.transaction do
        group.save!
        group.member_ids = [ @member.id ]
      end
    end

    assert_broadcast_on(stream(@member), groups_changed) { group.destroy! }
    assert_empty broadcasts_of(@outsider, "user_groups_changed")
  end
end
