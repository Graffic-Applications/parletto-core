require "test_helper"

# PCORE-241: a user's own sidebar section in one organization. A channel
# membership can only be listed under one of its user's sections in the
# channel's organization, and deleting a section puts its channels back.
class SidebarSectionTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("sections-model-me@example.com", "Sections Me")
    @other = create_user("sections-model-other@example.com", "Sections Other")
    @organization = create_organization("Sections Model Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("sections-model-room")
    @membership = ChannelMembership.create!(user: @user, channel: @channel)
  end

  def section(name = "Projects", user: @user, organization: @organization)
    SidebarSection.create!(user: user, organization: organization, name: name)
  end

  test "a name is required, stripped and at most 40 characters" do
    assert_equal "Projects", section("  Projects ").name
    assert_not SidebarSection.new(user: @user, organization: @organization, name: " ").valid?
    assert_not SidebarSection.new(user: @user, organization: @organization, name: "x" * 41).valid?
  end

  test "new sections go last, per user and organization" do
    first = section("One")
    second = section("Two")
    others = section("Theirs", user: @other)

    assert_equal [ 0, 1 ], [ first.position, second.position ]
    assert_equal 0, others.position
  end

  test "move_to! renumbers the user's sections" do
    a, b, c = %w[A B C].map { |name| section(name) }

    c.move_to!(0)

    assert_equal %w[C A B], @user.sidebar_sections.ordered.map(&:name)
    assert_equal [ 0, 1, 2 ], @user.sidebar_sections.ordered.map(&:position)
    a.reload.move_to!(99)
    assert_equal %w[C B A], @user.sidebar_sections.ordered.map(&:name)
  end

  test "only an organization's members get sections there" do
    outsider = create_user("sections-model-outsider@example.com", "Outsider")
    assert_not SidebarSection.new(user: outsider, organization: @organization, name: "Mine").valid?
  end

  test "a membership takes only its own user's section in the channel's organization" do
    @membership.update!(sidebar_section: section)

    @membership.sidebar_section = section("Theirs", user: @other)
    assert_not @membership.valid?
    assert_includes @membership.errors[:sidebar_section], "is not one of yours"

    other_org = Organization.create!(name: "Sections Model Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    @membership.sidebar_section = section("Elsewhere", organization: other_org)
    assert_not @membership.valid?
  end

  test "deleting a section puts its channels back" do
    projects = section
    @membership.update!(sidebar_section: projects)

    projects.destroy!

    assert_nil @membership.reload.sidebar_section_id
    assert ChannelMembership.exists?(@membership.id)
  end

  test "leaving the organization deletes the user's sections there" do
    section
    other_org = Organization.create!(name: "Sections Model Kept Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    kept = section("Kept", organization: other_org)

    @user.organization_memberships.find_by!(organization: @organization).destroy!

    assert_equal [ kept ], @user.sidebar_sections.reload.to_a
  end
end
