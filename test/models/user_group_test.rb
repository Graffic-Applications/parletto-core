require "test_helper"

# PCORE-223: a group handle is unique in its organization and can't be a
# keyword or a member's mention name.
class UserGroupTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("groups-model-owner@example.com", "Groups Owner")
    @organization = create_organization("Groups Model Org")
  end

  def group(handle, name: "Some group", organization: @organization)
    UserGroup.new(organization: organization, handle: handle, name: name)
  end

  test "a handle is stored lowercase, without a leading @" do
    g = group(" @Designers ")
    assert g.save
    assert_equal "designers", g.handle
  end

  test "a handle takes letters, numbers, hyphens and underscores" do
    assert group("ui-team_2").valid?
    %w[a two\ words -lead über dot.ted].each do |handle|
      assert_not group(handle).valid?, "#{handle.inspect} should be invalid"
    end
    assert_not group("x" * 31).valid?
  end

  test "channel and here are reserved" do
    %w[channel here Channel].each do |handle|
      g = group(handle)
      assert_not g.valid?
      assert_includes g.errors[:handle], "is reserved"
    end
  end

  test "a handle is unique within its organization only" do
    group("designers").save!
    duplicate = group("Designers")
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:handle], "has already been taken"

    other_org = Organization.create!(name: "Groups Model Other Org")
    assert group("designers", organization: other_org).valid?
  end

  test "a handle can't be the name of a member" do
    named = create_user("groups-model-named@example.com", "Ops")
    OrganizationMembership.create!(user: named, organization: @organization, role: "member")

    g = group("ops")
    assert_not g.valid?
    assert_includes g.errors[:handle], "is the name of a member"
  end

  test "a name is required" do
    assert_not group("designers", name: " ").valid?
  end

  test "members are limited to the organization's users" do
    outsider = create_user("groups-model-outsider@example.com", "Groups Outsider")
    g = group("designers")
    g.save!
    g.member_ids = [ @user.id, outsider.id ]

    assert_equal [ @user.id ], g.reload.user_ids
  end

  test "the organization's active bots can be members, revoked or foreign ones can't (PCORE-350)" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Grouped bot")
    bot.save!
    revoked = Bot.build_for(organization: @organization, created_by: @user, name: "Revoked bot")
    revoked.save!
    revoked.revoke!
    foreign = Bot.build_for(organization: Organization.create!(name: "Groups Model Bot Org"), created_by: @user, name: "Foreign bot")
    foreign.save!
    g = group("designers")
    g.save!

    g.member_ids = [ @user.id, bot.user_id, revoked.user_id, foreign.user_id ]

    assert_equal [ @user.id, bot.user_id ].sort, g.reload.user_ids.sort
  end

  test "revoking a bot drops it from its groups (PCORE-350)" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Grouped bot")
    bot.save!
    g = group("designers")
    g.save!
    g.member_ids = [ @user.id, bot.user_id ]

    bot.revoke!

    assert_equal [ @user.id ], g.reload.user_ids
  end

  test "leaving the organization drops the user from its groups" do
    member = create_user("groups-model-leaver@example.com", "Groups Leaver")
    membership = OrganizationMembership.create!(user: member, organization: @organization, role: "member")
    g = group("designers")
    g.save!
    g.member_ids = [ member.id, @user.id ]

    membership.destroy!

    assert_equal [ @user.id ], g.reload.user_ids
  end
end
