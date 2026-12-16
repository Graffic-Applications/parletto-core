require "test_helper"

# Open tabs and devices of a user refetch their organizations when
# a membership or an organization they're in changes (PCORE-651)
class MembershipBroadcastTest < ActiveSupport::TestCase
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("membership-broadcast-owner@example.com", "Owner")
    @organization = create_organization("Broadcast Org")
    @member = create_user("membership-broadcast-member@example.com", "Member")
  end

  def stream(user)
    NotificationsChannel.broadcasting_for(user)
  end

  def changed(organization = @organization)
    { type: "organizations_changed", organization_id: organization.id }
  end

  test "joining an organization tells the user" do
    assert_broadcast_on(stream(@member), changed) do
      OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    end
  end

  test "leaving or being removed tells the user" do
    membership = OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    assert_broadcast_on(stream(@member), changed) do
      membership.destroy!
    end
  end

  test "a role change tells the user, other updates don't" do
    membership = OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    assert_broadcast_on(stream(@member), changed) do
      membership.update!(role: "guest")
    end
    assert_no_broadcasts(stream(@member)) do
      membership.remember_channel(@organization.channels.first)
      membership.update!(welcome_message_dismissed_at: Time.current)
    end
  end

  test "nothing is sent before the transaction commits, nor when it rolls back" do
    assert_no_broadcasts(stream(@member)) do
      ActiveRecord::Base.transaction do
        OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
        assert_no_broadcasts(stream(@member))
        raise ActiveRecord::Rollback
      end
    end
  end

  test "renaming the organization tells every member and nobody else" do
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    outsider = create_user("membership-broadcast-outsider@example.com", "Outsider")

    assert_broadcast_on(stream(@user), changed) do
      assert_broadcast_on(stream(@member), changed) do
        assert_no_broadcasts(stream(outsider)) do
          @organization.update!(name: "Renamed Org")
        end
      end
    end
  end

  test "settings the list doesn't show tell nobody" do
    assert_no_broadcasts(stream(@user)) do
      @organization.update!(message_retention_days: 30)
    end
  end

  test "deleting the organization tells every member" do
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    assert_broadcast_on(stream(@user), changed) do
      assert_broadcast_on(stream(@member), changed) do
        @organization.destroy!
      end
    end
  end
end
