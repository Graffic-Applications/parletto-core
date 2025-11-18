require "test_helper"

class OrganizationMembershipTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization-membership@example.com", "Test User One")
    @organization = create_organization("Test Organization")
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  # Validations
  test "should be valid with valid attributes" do
    user2 = create_user("test2-organization-membership@example.com", "Test User Two")
    org2 = create_organization("Test Organization Two")
    membership = OrganizationMembership.new(user: user2, organization: org2, role: "member")
    assert membership.valid?
  end

  test "should require unique user per organization" do
    # Membership already exists from create_organization in setup
    duplicate = OrganizationMembership.new(user: @user, organization: @organization, role: "member")
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:user_id], "has already been taken"
  end

  test "should require role" do
    user2 = create_user("test3-organization-membership@example.com", "Test User Three")
    org2 = create_organization("Test Organization Three")
    membership = OrganizationMembership.new(user: user2, organization: org2, role: nil)
    assert_not membership.valid?
    assert_includes membership.errors[:role], "can't be blank"
  end

  test "should require role to be owner or member" do
    user2 = create_user("test4-organization-membership@example.com", "Test User Four")
    org2 = create_organization("Test Organization Four")
    membership = OrganizationMembership.new(user: user2, organization: org2, role: "invalid")
    assert_not membership.valid?
    assert_includes membership.errors[:role], "is not included in the list"
  end

  test "should accept owner role" do
    user2 = create_user("test5-organization-membership@example.com", "Test User Five")
    org2 = create_organization("Test Organization Five")
    membership = OrganizationMembership.new(user: user2, organization: org2, role: "owner")
    assert membership.valid?
  end

  # Associations
  test "should belong to user" do
    assert_respond_to OrganizationMembership.new, :user
  end

  test "should belong to organization" do
    assert_respond_to OrganizationMembership.new, :organization
  end

  # Methods
  test "owner? should return true for owner role" do
    # Membership already exists from create_organization in setup
    membership = OrganizationMembership.find_by(user: @user, organization: @organization)
    assert membership.owner?
  end

  test "owner? should return false for member role" do
    user2 = create_user("test7-organization-membership@example.com", "Test User Seven")
    org2 = create_organization("Test Organization Seven")
    membership = OrganizationMembership.create!(user: user2, organization: org2, role: "member")
    @created_objects << membership
    assert_not membership.owner?
  end

  test "member? should return true for member role" do
    user2 = create_user("test8-organization-membership@example.com", "Test User Eight")
    org2 = create_organization("Test Organization Eight")
    membership = OrganizationMembership.create!(user: user2, organization: org2, role: "member")
    @created_objects << membership
    assert membership.member?
  end

  test "member? should return false for owner role" do
    # Membership already exists from create_organization in setup
    membership = OrganizationMembership.find_by(user: @user, organization: @organization)
    assert_not membership.member?
  end

  # Callbacks
  test "should add user to General channel after creation" do
    user2 = create_user("test9-organization-membership@example.com", "Test User Nine")
    org = create_organization("New Organization")
    general_channel = org.channels.find_by(name: "General")

    membership = OrganizationMembership.create!(user: user2, organization: org, role: "member")
    @created_objects << membership

    assert general_channel.channel_memberships.exists?(user: user2)
  end

  test "should not duplicate General channel membership if already exists" do
    user2 = create_user("test10-organization-membership@example.com", "Test User Ten")
    org = create_organization("New Organization")
    general_channel = org.channels.find_by(name: "General")
    membership = ChannelMembership.create!(user: user2, channel: general_channel)
    @created_objects << membership

    assert_no_difference "general_channel.channel_memberships.count" do
      org_membership = OrganizationMembership.create!(user: user2, organization: org, role: "member")
      @created_objects << org_membership
    end
  end

  # Scopes
  test "owners scope should return only owner memberships" do
    # Owner membership already exists from create_organization in setup
    owner_membership = OrganizationMembership.find_by(user: @user, organization: @organization)
    user2 = create_user("test11-organization-membership@example.com", "Test User Eleven")
    org2 = create_organization("Test Organization Two")
    member_membership = OrganizationMembership.create!(user: user2, organization: org2, role: "member")
    @created_objects << member_membership

    owners = OrganizationMembership.owners
    assert_includes owners, owner_membership
    assert_not_includes owners, member_membership
  end

  test "members scope should return only member memberships" do
    # Owner membership already exists from create_organization in setup
    owner_membership = OrganizationMembership.find_by(user: @user, organization: @organization)
    user2 = create_user("test12-organization-membership@example.com", "Test User Twelve")
    org2 = create_organization("Test Organization Two")
    member_membership = OrganizationMembership.create!(user: user2, organization: org2, role: "member")
    @created_objects << member_membership

    members = OrganizationMembership.members
    assert_not_includes members, owner_membership
    assert_includes members, member_membership
  end
end
