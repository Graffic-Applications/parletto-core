require "test_helper"

class UserBlockTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("user-block-owner@example.com", "Olive Owner")
    @organization = create_organization("User Block Org")
    @me = member("user-block-me@example.com", "Mia Me")
    @pest = member("user-block-pest@example.com", "Pat Pest")
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    user
  end

  test "nobody blocks themselves, nor the same person twice" do
    assert_not UserBlock.new(blocker: @me, blocked: @me).valid?
    UserBlock.create!(blocker: @me, blocked: @pest)
    assert_not UserBlock.new(blocker: @me, blocked: @pest).valid?
    assert UserBlock.new(blocker: @pest, blocked: @me).valid?
  end

  test "blocker_ids_for names the DM's members who blocked a sender who isn't an owner" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    UserBlock.create!(blocker: @me, blocked: @user)
    dm = Channel.find_or_create_dm([ @me.id, @pest.id ], @organization)
    owner_dm = Channel.find_or_create_dm([ @me.id, @user.id ], @organization)
    room = Channel.create!(name: "user-block-room", organization: @organization, created_by: @user)

    assert_equal Set[@me.id], UserBlock.blocker_ids_for(sender: @pest, channel: dm)
    assert_empty UserBlock.blocker_ids_for(sender: @me, channel: dm)
    assert_empty UserBlock.blocker_ids_for(sender: @user, channel: owner_dm)
    assert_empty UserBlock.blocker_ids_for(sender: @pest, channel: room)
    assert_empty UserBlock.blocker_ids_for(sender: nil, channel: dm)
  end

  test "destroying either user removes the block" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    @pest.organization_memberships.destroy_all
    @pest.destroy!

    assert_equal 0, UserBlock.count
  end
end
