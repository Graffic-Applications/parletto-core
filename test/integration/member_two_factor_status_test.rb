require "test_helper"

# PCORE-288: Settings → Members tells owners which members have two-factor
# sign-in on, so they can see who a requirement would hold back. Only owners
# get the field; the members list stays a fixed number of queries.
class MemberTwoFactorStatusTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("2fa-status-owner@example.com", "Olive Owner")
    @organization = create_organization("Two-factor Status Org")
    @member = create_user("2fa-status-member@example.com", "Mia Member")
    @guest = create_user("2fa-status-guest@example.com", "Gus Guest")
    @secure = create_user("2fa-status-secure@example.com", "Sam Secure")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    OrganizationMembership.create!(user: @secure, organization: @organization, role: "member")
    @secure.start_two_factor_setup!
    @secure.enable_two_factor!(ROTP::TOTP.new(@secure.reload.otp_secret).now)
  end

  def members_path
    "/api/v1/organizations/#{@organization.id}/members"
  end

  test "an owner gets two_factor_enabled for each member" do
    log_in_as @user
    get members_path, as: :json
    assert_response :success

    status = response.parsed_body["members"].to_h { |m| [ m["email"], m["two_factor_enabled"] ] }
    assert_equal({ @user.email => false, @member.email => false, @guest.email => false, @secure.email => true }, status)
  end

  test "members and guests do not get the field" do
    [ @member, @guest ].each do |viewer|
      log_in_as viewer
      get members_path, as: :json
      assert_response :forbidden
      assert_not_includes response.body, "two_factor_enabled"
    end
  end

  test "the members list is a fixed number of queries however many members there are" do
    log_in_as @user
    get members_path, as: :json
    few = count_queries { get members_path, as: :json }

    4.times do |i|
      extra = create_user("2fa-status-extra-#{i}@example.com", "Extra #{i}")
      OrganizationMembership.create!(user: extra, organization: @organization, role: i.even? ? "member" : "guest")
    end
    @member.update!(otp_enabled_at: Time.current)

    assert_equal few, count_queries { get members_path, as: :json }
    assert_equal 8, response.parsed_body["members"].size
  end

  private

  # Every query, cached ones too, so the count holds on PostgreSQL (PCORE-242)
  def count_queries(&block)
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    queries.size
  end
end
