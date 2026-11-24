require "application_system_test_case"

# When a teammate signs up, the owner sees it without a reload (PCORE-528):
# "Bo joined #General" appears in the open channel as a muted system line,
# and the Members page moves an accepted invitation out of Pending.
class JoinMessagesSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Olga Owner", email: "owner-join-messages@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Joins")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @general = @organization.channels.find_by!(name: "General")
  end

  def sign_up(name, email, **params)
    visit signup_path(**params)
    fill_in "name", with: name
    fill_in "email", with: email unless find_field("email").value == email
    fill_in "password", with: "parletto-demo-42"
    fill_in "password_confirmation", with: "parletto-demo-42"
    click_button "Sign up"
    assert_no_current_path signup_path, ignore_query: true
  end

  test "the owner sees Bo join #General through the invite link, live" do
    link = @organization.join_links.create!(created_by: @owner, expires_at: 7.days.from_now)
    log_in_as(@owner)
    await_cable_subscription { visit "/organizations/#{@organization.id}/channels/#{@general.id}" }
    assert_selector "trix-editor"

    using_session(:bo) do
      sign_up("Bo", "bo-join-messages@example.com", join_token: link.token)
    end

    line = find("[data-system-message='system_join']", text: "Bo joined #General")
    assert line.has_css?("time")
    # No avatar or hover toolbar
    assert_no_css "[data-system-message] img"
    line.hover
    assert_no_css "[data-system-message] button"
    assert_equal 0, @general.channel_memberships.find_by!(user: @owner).reload.unread_count
  end

  # PCORE-531: the other channel events arrive the same way
  test "the owner sees Bo leave and the channel get renamed, live" do
    bo = User.create!(name: "Bo", email: "bo-leave-messages@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    OrganizationMembership.create!(user: bo, organization: @organization, role: "member")
    design = Channel.create!(name: "design", organization: @organization, created_by: @owner)
    ChannelMembership.create!(user: @owner, channel: design)
    ChannelMembership.create!(user: bo, channel: design).destroy!
    log_in_as(@owner)
    await_cable_subscription { visit "/organizations/#{@organization.id}/channels/#{design.id}" }
    assert_selector "trix-editor"

    ChannelEventMessages.left(user: bo, channel: design)
    design.update!(name: "product")
    ChannelEventMessages.updated(user: @owner, channel: design)

    assert_selector "[data-system-message='system_leave']", text: "Bo left #design"
    assert_selector "[data-system-message='system_rename']", text: "Olga Owner renamed the channel from #design to #product"
    assert_no_css "[data-system-message] img"
  end

  test "an accepted invitation leaves Pending on the Members page without a reload" do
    OrganizationInvitation.create!(organization: @organization, invited_by: @owner, email: "dan-join-messages@example.com")
    log_in_as(@owner)
    await_cable_subscription { visit "/organizations/#{@organization.id}/settings/members" }
    assert_text "Pending Invitations"
    assert_text "dan-join-messages@example.com"
    assert_no_text "Dan Dev"

    using_session(:dan) do
      invitation = OrganizationInvitation.find_by!(email: "dan-join-messages@example.com")
      sign_up("Dan Dev", "dan-join-messages@example.com", invitation_token: invitation.token)
    end

    assert_text "Dan Dev"
    assert_no_text "Pending Invitations"
  end
end
