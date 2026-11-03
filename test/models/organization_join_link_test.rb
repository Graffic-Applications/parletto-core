require "test_helper"

# PCORE-231: shareable invite links. Only the token's digest is stored, and
# expiry, max uses and revoke are all checked here.
class OrganizationJoinLinkTest < ActiveSupport::TestCase
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @joiner = User.create!(name: "Joiner", email: "joiner-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  def create_link(**attributes)
    @organization.join_links.create!(created_by: @owner, expires_at: 7.days.from_now, **attributes)
  end

  test "stores only a digest of the token" do
    link = create_link

    assert link.token.present?
    assert_equal OpenSSL::Digest::SHA256.hexdigest(link.token), link.token_digest
    assert_not_includes OrganizationJoinLink.column_names, "token"
    assert_nil OrganizationJoinLink.find(link.id).token
  end

  test "finds a link by its token and nothing else" do
    link = create_link

    assert_equal link, OrganizationJoinLink.find_by_token(link.token)
    assert_nil OrganizationJoinLink.find_by_token(link.token_digest)
    assert_nil OrganizationJoinLink.find_by_token("not-a-token")
    assert_nil OrganizationJoinLink.find_by_token("")
    assert_nil OrganizationJoinLink.find_by_token(nil)
  end

  test "expires_at_for maps the expiry options and refuses others" do
    freeze_time do
      assert_equal 1.day.from_now, OrganizationJoinLink.expires_at_for("1_day")
      assert_equal 7.days.from_now, OrganizationJoinLink.expires_at_for("7_days")
      assert_equal 30.days.from_now, OrganizationJoinLink.expires_at_for("30_days")
      assert_nil OrganizationJoinLink.expires_at_for("never")
      assert_raises(ArgumentError) { OrganizationJoinLink.expires_at_for("1_year") }
    end
  end

  test "a link without expiry never expires" do
    link = create_link(expires_at: nil)

    travel 10.years do
      assert link.usable?
      assert_equal link, OrganizationJoinLink.find_usable(link.token)
    end
  end

  test "an expired link cannot be used" do
    link = create_link(expires_at: 1.day.from_now)

    travel 1.day + 1.second do
      assert link.expired?
      assert_equal "expired", link.status
      assert_nil OrganizationJoinLink.find_usable(link.token)
      assert_not link.join!(@joiner)
      assert_not @joiner.member_of?(@organization)
    end
  end

  test "a revoked link cannot be used" do
    link = create_link
    link.revoke!

    assert_equal "revoked", link.status
    assert_nil OrganizationJoinLink.find_usable(link.token)
    assert_not link.join!(@joiner)
    assert_not @joiner.member_of?(@organization)
  end

  test "max uses: the link stops working once used up" do
    link = create_link(max_uses: 1)

    assert_equal :joined, link.join!(@joiner)
    assert_equal 1, link.uses_count
    assert link.used_up?
    assert_equal "used_up", link.status

    other = User.create!(name: "Other", email: "other-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not link.join!(other)
    assert_not other.member_of?(@organization)
    assert_equal 1, link.reload.uses_count
  end

  test "max uses is checked in the database, not only on the loaded record" do
    link = create_link(max_uses: 1)
    stale = OrganizationJoinLink.find(link.id)
    link.join!(@joiner)

    other = User.create!(name: "Other", email: "other-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not stale.join!(other)
    assert_equal 1, link.reload.uses_count
  end

  test "joining adds a member with the General channel, as an accepted invitation does" do
    organization = Organization.create!(name: "Join Link General")
    link = organization.join_links.create!(created_by: @owner)

    assert_equal :joined, link.join!(@joiner)

    assert_equal "member", @joiner.organization_membership_for(organization).role
    assert organization.channels.find_by!(name: "General").channel_memberships.exists?(user: @joiner)
  end

  test "joining again as a member uses nothing" do
    link = create_link(max_uses: 5)
    link.join!(@joiner)

    assert_equal :already_member, link.join!(@joiner)
    assert_equal 1, link.reload.uses_count
    assert_equal :already_member, create_link(max_uses: 1).join!(@owner)
  end

  test "max uses must be a positive whole number" do
    assert_not @organization.join_links.build(created_by: @owner, max_uses: 0).valid?
    assert_not @organization.join_links.build(created_by: @owner, max_uses: -1).valid?
    assert_not @organization.join_links.build(created_by: @owner, max_uses: 10_001).valid?
    assert @organization.join_links.build(created_by: @owner, max_uses: nil).valid?
  end

  test "deleting the organization deletes its links" do
    link = create_link

    @organization.destroy!

    assert_not OrganizationJoinLink.exists?(link.id)
  end
end
