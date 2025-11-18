require "test_helper"

class OrganizationInvitationTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization-invitation@example.com", "Test User One")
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
    invitation = OrganizationInvitation.new(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    assert invitation.valid?
  end

  test "should require email" do
    invitation = OrganizationInvitation.new(organization: @organization, invited_by: @user)
    assert_not invitation.valid?
    assert_includes invitation.errors[:email], "can't be blank"
  end

  test "should require valid email format" do
    invitation = OrganizationInvitation.new(
      organization: @organization,
      invited_by: @user,
      email: "invalid-email"
    )
    assert_not invitation.valid?
    assert_includes invitation.errors[:email], "is invalid"
  end

  test "should require unique email per organization" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    duplicate = OrganizationInvitation.new(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:email], "has already been invited to this organization"
  end

  test "should allow same email for different organizations" do
    org2 = create_organization("Test Organization Two")
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    invitation2 = OrganizationInvitation.new(
      organization: org2,
      invited_by: @user,
      email: "test@example.com"
    )
    assert invitation2.valid?
  end

  # Callbacks
  test "should generate token on create" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    assert_not_nil invitation.token
    assert invitation.token.length > 0
  end

  test "should set expiration on create" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    assert_not_nil invitation.expires_at
    assert invitation.expires_at > Time.current
  end

  # Associations
  test "should belong to organization" do
    assert_respond_to OrganizationInvitation.new, :organization
  end

  test "should belong to invited_by" do
    assert_respond_to OrganizationInvitation.new, :invited_by
  end

  # Methods
  test "accepted? should return true if accepted_at is present" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    invitation.update!(accepted_at: Time.current)
    assert invitation.accepted?
  end

  test "accepted? should return false if accepted_at is nil" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation
    assert_not invitation.accepted?
  end

  test "expired? should return true if expires_at is in past" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com",
      expires_at: 1.day.ago
    )
    @created_objects << invitation
    assert invitation.expired?
  end

  test "expired? should return false if expires_at is in future" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com",
      expires_at: 1.day.from_now
    )
    @created_objects << invitation
    assert_not invitation.expired?
  end

  test "accept! should create organization membership" do
    user2 = create_user("test2-organization-invitation@example.com", "Test User Two")
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: user2.email
    )
    @created_objects << invitation

    assert_difference "@organization.organization_memberships.count", 1 do
      invitation.accept!(user2)
    end
    membership = @organization.organization_memberships.find_by(user: user2)
    @created_objects << membership if membership

    assert @organization.organization_memberships.exists?(user: user2, role: "member")
  end

  test "accept! should mark invitation as accepted" do
    user2 = create_user("test3-organization-invitation@example.com", "Test User Two")
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: user2.email
    )
    @created_objects << invitation

    invitation.accept!(user2)
    assert invitation.accepted?
  end

  test "accept! should return false if already accepted" do
    user2 = create_user("test4-organization-invitation@example.com", "Test User Two")
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: user2.email,
      accepted_at: Time.current
    )
    @created_objects << invitation

    assert_not invitation.accept!(user2)
  end

  test "accept! should return false if expired" do
    user2 = create_user("test5-organization-invitation@example.com", "Test User Two")
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: user2.email,
      expires_at: 1.day.ago
    )
    @created_objects << invitation

    assert_not invitation.accept!(user2)
  end

  # Scopes
  test "pending scope should return unaccepted invitations" do
    inv1 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "pending@example.com"
    )
    inv2 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "accepted@example.com",
      accepted_at: Time.current
    )
    @created_objects << inv1 << inv2

    pending = OrganizationInvitation.pending
    assert_includes pending, inv1
    assert_not_includes pending, inv2
  end

  test "expired scope should return expired invitations" do
    inv1 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "expired@example.com",
      expires_at: 1.day.ago
    )
    inv2 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "active@example.com",
      expires_at: 1.day.from_now
    )
    @created_objects << inv1 << inv2

    expired = OrganizationInvitation.expired
    assert_includes expired, inv1
    assert_not_includes expired, inv2
  end

  test "active scope should return pending and non-expired invitations" do
    inv1 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "active@example.com",
      expires_at: 1.day.from_now
    )
    inv2 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "expired@example.com",
      expires_at: 1.day.ago
    )
    inv3 = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "accepted@example.com",
      accepted_at: Time.current
    )
    @created_objects << inv1 << inv2 << inv3

    active = OrganizationInvitation.active
    assert_includes active, inv1
    assert_not_includes active, inv2
    assert_not_includes active, inv3
  end
end
