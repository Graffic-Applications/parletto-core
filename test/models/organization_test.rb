require "test_helper"

class OrganizationTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization@example.com", "Test User One")
  end

  # Validations
  test "should be valid with valid attributes" do
    org = Organization.new(name: "Test Organization")
    assert org.valid?
  end

  test "message retention is off by default and only 30, 90 or 365 days (PCORE-249)" do
    org = Organization.new(name: "Retention Org")
    assert_nil org.message_retention_days
    assert org.valid?

    [ 30, 90, 365 ].each do |days|
      org.message_retention_days = days
      assert org.valid?, "#{days} days should be valid"
    end

    [ 0, 7, 31, -30 ].each do |days|
      org.message_retention_days = days
      assert_not org.valid?, "#{days} days should be invalid"
      assert org.errors[:message_retention_days].any?
    end
  end

  test "should require name" do
    org = Organization.new
    assert_not org.valid?
    assert_includes org.errors[:name], "can't be blank"
  end

  test "should require name to be at least 2 characters" do
    org = Organization.new(name: "A")
    assert_not org.valid?
    assert_includes org.errors[:name], "is too short (minimum is 2 characters)"
  end

  test "should require name to be at most 100 characters" do
    org = Organization.new(name: "A" * 101)
    assert_not org.valid?
    assert_includes org.errors[:name], "is too long (maximum is 100 characters)"
  end

  test "should require slug" do
    org = Organization.new(name: "Test Org")
    org.valid?
    assert_not_nil org.slug
  end

  test "should require unique slug" do
    org1 = Organization.create!(name: "Test Organization")
    @created_objects << org1
    org2 = Organization.new(name: "Another Organization", slug: org1.slug)
    assert_not org2.valid?
    assert_includes org2.errors[:slug], "has already been taken"
  end

  test "should validate slug format" do
    org = Organization.new(name: "Test Org", slug: "INVALID SLUG!")
    assert_not org.valid?
    assert_includes org.errors[:slug], "can only contain lowercase letters, numbers, and hyphens"
  end

  test "should accept valid slug format" do
    org = Organization.new(name: "Test Org", slug: "test-org-123")
    org.valid?
    assert org.errors[:slug].empty?
  end

  # Callbacks
  test "should generate slug from name on create" do
    org = Organization.create!(name: "My Test Organization")
    @created_objects << org
    assert_equal "my-test-organization", org.slug
  end

  test "should handle special characters in slug generation" do
    org = Organization.create!(name: "Test & Organization!")
    @created_objects << org
    assert_equal "test-organization", org.slug
  end

  test "should ensure unique slug when duplicates exist" do
    org1 = Organization.create!(name: "Test Organization")
    @created_objects << org1
    org2 = Organization.create!(name: "Test Organization")
    @created_objects << org2
    assert_equal "test-organization-1", org2.slug
  end

  test "should create General channel after creation" do
    assert_difference "Channel.count", 1 do
      org = Organization.create!(name: "New Organization")
      @created_objects << org
      general_channel = org.channels.find_by(name: "General")
      @created_objects << general_channel if general_channel
      assert Channel.exists?(name: "General", organization: org)
    end
  end

  test "should add existing members to General channel" do
    org = Organization.create!(name: "New Organization")
    @created_objects << org
    general_channel = org.channels.find_by(name: "General")
    @created_objects << general_channel if general_channel
    membership = OrganizationMembership.create!(user: @user, organization: org, role: "owner")
    @created_objects << membership

    assert general_channel.channel_memberships.exists?(user: @user)
  end

  # Associations
  test "should have many organization_memberships" do
    assert_respond_to Organization.new, :organization_memberships
  end

  test "should have many users through organization_memberships" do
    assert_respond_to Organization.new, :users
  end

  test "should have many organization_invitations" do
    assert_respond_to Organization.new, :organization_invitations
  end

  test "should have many channels" do
    assert_respond_to Organization.new, :channels
  end

  # Methods
  test "owners should return only users with owner role" do
    org = Organization.create!(name: "Test Org")
    @created_objects << org
    general_channel = org.channels.find_by(name: "General")
    @created_objects << general_channel if general_channel
    user1 = create_user("test2-organization@example.com", "Test User Two")
    user2 = create_user("test3-organization@example.com", "Test User Three")

    membership1 = OrganizationMembership.create!(user: user1, organization: org, role: "owner")
    membership2 = OrganizationMembership.create!(user: user2, organization: org, role: "member")
    @created_objects << membership1 << membership2

    owners = org.owners
    assert_includes owners, user1
    assert_not_includes owners, user2
  end

  test "members should return only users with member role" do
    org = Organization.create!(name: "Test Org")
    @created_objects << org
    general_channel = org.channels.find_by(name: "General")
    @created_objects << general_channel if general_channel
    user1 = create_user("test4-organization@example.com", "Test User Two")
    user2 = create_user("test5-organization@example.com", "Test User Three")

    membership1 = OrganizationMembership.create!(user: user1, organization: org, role: "owner")
    membership2 = OrganizationMembership.create!(user: user2, organization: org, role: "member")
    @created_objects << membership1 << membership2

    members = org.members
    assert_not_includes members, user1
    assert_includes members, user2
  end

  test "owners and members count each user once when they belong to several organizations" do
    owner = create_user("multi-owner-organization@example.com", "Multi Owner")
    member = create_user("multi-member-organization@example.com", "Multi Member")
    orgs = 3.times.map do |i|
      org = Organization.create!(name: "Multi Org #{i}")
      @created_objects << org
      @created_objects << OrganizationMembership.create!(user: owner, organization: org, role: "owner")
      @created_objects << OrganizationMembership.create!(user: member, organization: org, role: "member")
      org
    end

    org = orgs.first
    assert_equal 1, org.owners.count
    assert_equal [ owner ], org.owners.to_a
    assert_equal 1, org.members.count
    assert_equal [ member ], org.members.to_a
  end

  test "pending_invitations should return non-expired, unaccepted invitations" do
    org = Organization.create!(name: "Test Org")
    @created_objects << org
    general_channel = org.channels.find_by(name: "General")
    @created_objects << general_channel if general_channel
    membership = OrganizationMembership.create!(user: @user, organization: org, role: "owner")
    @created_objects << membership
    inv1 = OrganizationInvitation.create!(
      organization: org,
      invited_by: @user,
      email: "test1@example.com",
      expires_at: 1.day.from_now
    )
    inv2 = OrganizationInvitation.create!(
      organization: org,
      invited_by: @user,
      email: "test2@example.com",
      expires_at: 1.day.ago,
      accepted_at: nil
    )
    inv3 = OrganizationInvitation.create!(
      organization: org,
      invited_by: @user,
      email: "test3@example.com",
      expires_at: 1.day.from_now,
      accepted_at: Time.current
    )
    @created_objects << inv1 << inv2 << inv3

    pending = org.pending_invitations
    assert_includes pending, inv1
    assert_not_includes pending, inv2
    assert_not_includes pending, inv3
  end

  test "expired_invitations should return expired, unaccepted invitations" do
    org = Organization.create!(name: "Test Org")
    @created_objects << org
    general_channel = org.channels.find_by(name: "General")
    @created_objects << general_channel if general_channel
    membership = OrganizationMembership.create!(user: @user, organization: org, role: "owner")
    @created_objects << membership
    inv1 = OrganizationInvitation.create!(
      organization: org,
      invited_by: @user,
      email: "test1@example.com",
      expires_at: 1.day.ago
    )
    inv2 = OrganizationInvitation.create!(
      organization: org,
      invited_by: @user,
      email: "test2@example.com",
      expires_at: 1.day.from_now
    )
    @created_objects << inv1 << inv2

    expired = org.expired_invitations
    assert_includes expired, inv1
    assert_not_includes expired, inv2
  end

  # Scopes
  test "for_user scope should return organizations user is member of" do
    org1 = create_organization("Test Organization One")
    org2 = create_organization("Test Organization Two")
    # org2 already has @user as owner from create_organization, so no need to create another membership

    user_orgs = Organization.for_user(@user)
    assert_includes user_orgs, org1
    assert_includes user_orgs, org2
  end
end
