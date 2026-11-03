require "application_system_test_case"

# PCORE-161: the sign-up page reached from an invitation link prefills the
# invited email and names the organization. Changing the email says the
# invitation only works for the address it was sent to.
class InvitationSignupTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Owner", email: "owner-invitation-signup@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Invitations")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @owner, email: "dan@example.com")
  end

  def mismatch_message
    "This invitation is for dan@example.com and only works with that address. Sign up with it to join Acme Invitations."
  end

  def fill_in_rest_of_form
    fill_in "name", with: "Dan"
    fill_in "password", with: "parletto-demo-42"
    fill_in "password_confirmation", with: "parletto-demo-42"
  end

  [ "open", "invite_only" ].each do |mode|
    test "#{mode}: the invitation link prefills the email, names the organization and joins it" do
      with_signup(mode) do
        visit signup_path(invitation_token: @invitation.token)

        assert_text "You're signing up to join Acme Invitations."
        assert_field "email", with: "dan@example.com"
        assert_no_text mismatch_message

        fill_in_rest_of_form
        click_button "Sign up"

        assert_current_path %r{\A/(channels|organizations)}
        assert User.find_by!(email: "dan@example.com").member_of?(@organization)
      end
    end

    test "#{mode}: another email on the invitation link says the invitation only works for its email" do
      with_signup(mode) do
        visit signup_path(invitation_token: @invitation.token)
        assert_field "email", with: "dan@example.com"

        fill_in "email", with: "dan.smith@example.com"
        assert_text mismatch_message

        fill_in "email", with: "DAN@example.com"
        assert_no_text mismatch_message
      end
    end
  end

  test "invite_only: submitting another email is refused with the invited address" do
    with_signup("invite_only") do
      visit signup_path(invitation_token: @invitation.token)
      assert_field "email", with: "dan@example.com"

      fill_in "email", with: "dan.smith@example.com"
      fill_in_rest_of_form
      click_button "Sign up"

      assert_text mismatch_message
      assert_no_text "by invitation only"
      assert_not User.exists?(email: "dan.smith@example.com")
    end
  end
end
