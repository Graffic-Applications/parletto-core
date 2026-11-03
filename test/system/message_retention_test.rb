require "application_system_test_case"

# PCORE-249: an owner picks 90 days under Message retention in Organization
# details; the setting is saved and survives a reload.
class MessageRetentionSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Retention Owner", email: "retention-owner@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Retention")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @general = @organization.channels.find_by(name: "General") || @organization.channels.create!(name: "General")
    @owner.ensure_membership_in(@general)
  end

  test "an owner sets message retention to 90 days and back to forever" do
    log_in_as(@owner)
    visit organization_organization_settings_details_path(@organization)

    assert_text "Messages older than this are deleted every night."
    assert_equal "forever", find("select#message-retention").value

    select "90 days", from: "Keep messages"
    assert_text "Messages older than 90 days will be deleted"
    assert_equal 90, @organization.reload.message_retention_days

    visit organization_organization_settings_details_path(@organization)
    assert_equal "90", find("select#message-retention").value

    select "Keep forever", from: "Keep messages"
    assert_text "Messages will be kept forever"
    assert_nil @organization.reload.message_retention_days
  end
end
