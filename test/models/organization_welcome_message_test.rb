require "test_helper"

# PCORE-259: the owner's welcome note, shown once to people who join
class OrganizationWelcomeMessageTest < ActiveSupport::TestCase
  setup do
    @created_objects = []
    @organization = organizations(:one)
  end

  def join(role: "member")
    user = create_user("welcome-#{SecureRandom.hex(4)}@example.com", "Newcomer")
    @organization.organization_memberships.create!(user: user, role: role)
  end

  test "blank turns it off and clears when it was turned on" do
    @organization.update!(welcome_message: "  Hello!  ")
    assert_equal "Hello!", @organization.welcome_message
    assert @organization.welcome_message_set_at

    @organization.update!(welcome_message: "   ")
    assert_nil @organization.welcome_message
    assert_nil @organization.welcome_message_set_at
  end

  test "editing the message keeps the time it was turned on" do
    travel_to 2.days.ago do
      @organization.update!(welcome_message: "Hello")
    end
    set_at = @organization.welcome_message_set_at

    @organization.update!(welcome_message: "Hello there")
    assert_equal set_at, @organization.welcome_message_set_at
  end

  test "at most 2000 characters" do
    @organization.welcome_message = "a" * 2001
    assert_not @organization.valid?
    assert @organization.errors[:welcome_message].any?

    @organization.welcome_message = "a" * 2000
    assert @organization.valid?
  end

  test "only people who joined after it was turned on get it, until they dismiss it" do
    existing = join
    travel 1.minute
    @organization.update!(welcome_message: "Welcome aboard")
    travel 1.minute
    newcomer = join
    guest = join(role: "guest")
    owner = join(role: "owner")

    assert_nil @organization.welcome_message_for(existing)
    assert_equal "Welcome aboard", @organization.welcome_message_for(newcomer)
    assert_equal "Welcome aboard", @organization.welcome_message_for(guest)
    assert_nil @organization.welcome_message_for(owner)

    newcomer.update!(welcome_message_dismissed_at: Time.current)
    assert_nil @organization.welcome_message_for(newcomer)
  end

  test "nothing when it is off" do
    assert_nil @organization.welcome_message_for(join)
  end
end
