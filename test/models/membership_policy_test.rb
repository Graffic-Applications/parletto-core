require "test_helper"

# The seam a host plugs a seat or organization limit into (PCORE-702):
# default allow, the answers a host may give, and the change hook.
class MembershipPolicyTest < ActiveSupport::TestCase
  setup do
    @organization = organizations(:one)
    @user = User.create!(name: "Newcomer", email: "newcomer-#{SecureRandom.hex(4)}@example.com",
                         password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  # Records on_membership_change calls
  class RecordingPolicy
    attr_reader :changes

    def initialize
      @changes = []
    end

    def can_add_member?(_organization, _user = nil) = true
    def can_create_organization?(_user) = true

    def on_membership_change(organization)
      @changes << organization.id
    end
  end

  test "by default everything is allowed" do
    assert MembershipPolicy.can_add_member?(@organization, @user).allowed?
    assert MembershipPolicy.can_add_member?(@organization).allowed?
    assert MembershipPolicy.can_create_organization?(@user).allowed?
    assert_nil MembershipPolicy.can_add_member?(@organization, @user).reason
    assert_nothing_raised { MembershipPolicy.check_add_member!(@organization, @user) }
    assert_nothing_raised { MembershipPolicy.on_membership_change(@organization) }
  end

  test "a denial carries the policy's reason, and check_add_member! raises it" do
    policy = DenyingPolicy.new("Your plan has 3 seats.")
    with_membership_policy(policy) do
      decision = MembershipPolicy.can_add_member?(@organization, @user)
      assert decision.denied?
      assert_equal "Your plan has 3 seats.", decision.reason

      error = assert_raises(MembershipPolicy::Denied) { MembershipPolicy.check_add_member!(@organization) }
      assert_equal "Your plan has 3 seats.", error.message
      assert_equal "membership_policy", error.code
      assert_equal [ :can_add_member?, @organization, nil ], policy.calls.last
    end
  end

  test "a host may answer true or false; false gets a default reason" do
    no = Class.new do
      def self.can_add_member?(*) = false
      def self.can_create_organization?(*) = false
    end
    with_membership_policy(no) do
      assert_equal MembershipPolicy::SEAT_LIMIT_MESSAGE, MembershipPolicy.can_add_member?(@organization, @user).reason
      assert_equal MembershipPolicy::ORGANIZATION_LIMIT_MESSAGE, MembershipPolicy.can_create_organization?(@user).reason
    end
  end

  test "bots are never asked about" do
    bot = Bot.build_for(organization: @organization, created_by: users(:one), name: "CI bot")
    bot.save!
    policy = DenyingPolicy.new("No seats.")
    with_membership_policy(policy) do
      assert MembershipPolicy.can_add_member?(@organization, bot.user).allowed?
    end
    assert_empty policy.calls
  end

  test "the hook runs after a membership is created, changes role and is destroyed" do
    policy = RecordingPolicy.new
    with_membership_policy(policy) do
      membership = @organization.organization_memberships.create!(user: @user, role: "member")
      assert_equal [ @organization.id ], policy.changes

      membership.update!(role: "guest")
      assert_equal 2, policy.changes.size
      membership.touch
      assert_equal 2, policy.changes.size, "only a role change counts"

      membership.destroy!
      assert_equal [ @organization.id ] * 3, policy.changes
    end
  end

  test "x.on_membership_change may be a callable or a job class" do
    called = []
    with_config(:on_membership_change, ->(organization) { called << organization }) do
      @organization.organization_memberships.create!(user: @user, role: "member")
    end
    assert_equal [ @organization ], called

    job = Class.new(ApplicationJob) { def perform(_organization); end }
    enqueued = []
    job.define_singleton_method(:perform_later) { |organization| enqueued << organization }
    with_config(:on_membership_change, job) do
      @user.organization_membership_for(@organization).destroy!
    end
    assert_equal [ @organization ], enqueued
  end

  test "a failing hook is reported and doesn't undo the change" do
    failing = RecordingPolicy.new
    def failing.on_membership_change(_organization) = raise("billing is down")
    with_membership_policy(failing) do
      assert_nothing_raised { @organization.organization_memberships.create!(user: @user, role: "member") }
    end
    assert @user.member_of?(@organization)
  end

  test "deleting the organization doesn't call the hook for each membership" do
    organization = Organization.create!(name: "Short lived")
    organization.organization_memberships.create!(user: @user, role: "owner")
    policy = RecordingPolicy.new
    with_membership_policy(policy) { organization.destroy! }
    assert_empty policy.changes
  end
end
