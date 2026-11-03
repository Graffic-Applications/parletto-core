require "test_helper"

# PCORE-249: owners pick how long the organization keeps messages through
# /api/v1/message_retention (organization from the session). Off by default.
class MessageRetentionTest < ActionDispatch::IntegrationTest
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @member = User.create!(name: "Member", email: "retention-member-#{SecureRandom.hex(4)}@example.com",
      password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization.organization_memberships.create!(user: @member, role: "member")
  end

  test "keeps messages forever until an owner picks a period" do
    log_in_as @owner

    get "/api/v1/message_retention", as: :json
    assert_response :success
    assert_nil response.parsed_body["days"]
    assert_equal [ 30, 90, 365 ], response.parsed_body["options"]
  end

  test "an owner sets 90 days and back to forever, each change in the audit log" do
    log_in_as @owner

    assert_difference -> { @organization.audit_events.where(action: "message_retention_changed").count }, 1 do
      patch "/api/v1/message_retention", params: { days: 90 }, as: :json
    end
    assert_response :success
    assert_equal 90, response.parsed_body["days"]
    assert_equal 90, @organization.reload.message_retention_days
    event = @organization.audit_events.order(:id).last
    assert_equal @owner, event.actor
    assert_equal({ "from" => nil, "to" => 90 }, event.metadata)

    patch "/api/v1/message_retention", params: { days: nil }, as: :json
    assert_response :success
    assert_nil response.parsed_body["days"]
    assert_nil @organization.reload.message_retention_days
    assert_equal({ "from" => 90, "to" => nil }, @organization.audit_events.order(:id).last.metadata)
  end

  test "saving the same period again writes no audit event" do
    @organization.update!(message_retention_days: 30)
    log_in_as @owner

    assert_no_difference -> { @organization.audit_events.count } do
      patch "/api/v1/message_retention", params: { days: 30 }, as: :json
    end
    assert_response :success
  end

  test "refuses periods other than 30, 90 and 365 days, and leaves the setting alone" do
    @organization.update!(message_retention_days: 365)
    log_in_as @owner

    [ 7, 0, "abc", "30.5" ].each do |days|
      patch "/api/v1/message_retention", params: { days: days }, as: :json
      assert_response :unprocessable_entity, "#{days.inspect} was accepted"
      assert_equal 365, @organization.reload.message_retention_days
    end
  end

  test "a member can neither read nor change it" do
    log_in_as @member

    get "/api/v1/message_retention", as: :json
    assert_response :forbidden

    patch "/api/v1/message_retention", params: { days: 30 }, as: :json
    assert_response :forbidden
    assert_nil @organization.reload.message_retention_days
  end
end
