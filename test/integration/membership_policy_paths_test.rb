require "test_helper"

# Every way into an organization, and every way to create one, asks the
# host's MembershipPolicy, and a refusal shows its reason: a 403 with code
# "membership_policy" in JSON, a flash in HTML (PCORE-702). With no policy
# configured nothing changes, which the rest of the suite covers.
class MembershipPolicyPathsTest < ActionDispatch::IntegrationTest
  REASON = "Acme's plan has 3 seats, all taken.".freeze

  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @invitee = new_user("invitee")
    @policy = DenyingPolicy.new(REASON)
  end

  def new_user(prefix)
    User.create!(name: prefix.capitalize, email: "#{prefix}-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  def invite(user = @invitee)
    @organization.organization_invitations.create!(invited_by: @owner, email: user.email)
  end

  def assert_denied_json
    assert_response :forbidden
    body = response.parsed_body
    assert_equal REASON, body["error"]
    assert_equal [ REASON ], body["errors"]
    assert_equal "membership_policy", body["code"]
  end

  # Joining

  test "accepting an invitation from its link" do
    invitation = invite
    log_in_as @invitee
    with_membership_policy(@policy) { post invitation_path(invitation.token), as: :json }

    assert_denied_json
    assert_not @invitee.member_of?(@organization)
    assert_not invitation.reload.accepted?
    assert_equal [ :can_add_member?, @organization, @invitee ], @policy.calls.sole
  end

  test "accepting an invitation from its link, in HTML" do
    invitation = invite
    log_in_as @invitee
    with_membership_policy(@policy) { post invitation_path(invitation.token) }

    assert_response :redirect
    assert_equal REASON, flash[:danger]
    assert_not @invitee.member_of?(@organization)
  end

  test "accepting an invitation from the onboarding page" do
    invite
    log_in_as @invitee
    with_membership_policy(@policy) { post accept_invitation_onboarding_organization_path(@organization), as: :json }

    assert_denied_json
    assert_not @invitee.member_of?(@organization)
  end

  test "accepting an invitation from the notification inbox" do
    notification = UserNotification.notify_invitation(invite)
    log_in_as @invitee
    with_membership_policy(@policy) { post api_v1_accept_notification_path(notification), as: :json }

    assert_denied_json
    assert_not @invitee.member_of?(@organization)
  end

  test "joining with an invite link, which isn't used up" do
    link = @organization.join_links.create!(created_by: @owner, expires_at: 7.days.from_now, max_uses: 1)
    log_in_as @invitee
    with_membership_policy(@policy) { post "/join/#{link.token}", as: :json }

    assert_denied_json
    assert_not @invitee.member_of?(@organization)
    assert_equal 0, link.reload.uses_count
  end

  test "signing up with an invitation keeps the account and says why it didn't join" do
    email = "signup-#{SecureRandom.hex(4)}@example.com"
    invitation = @organization.organization_invitations.create!(invited_by: @owner, email: email)
    with_membership_policy(@policy) do
      post users_path, params: { user: { name: "Sig", email: email, password: "parletto-demo-42", password_confirmation: "parletto-demo-42" },
                                 invitation_token: invitation.token }, as: :json
    end

    assert_response :success
    assert_equal onboarding_organizations_path, response.parsed_body["redirect_url"]
    assert_includes response.parsed_body["message"], REASON
    user = User.find_by!(email: email)
    assert_not user.member_of?(@organization)
    assert_not invitation.reload.accepted?
  end

  # Inviting: the owner hears of it before the invitee does

  test "sending an invitation from the API, with no account yet" do
    log_in_as @owner
    with_membership_policy(@policy) do
      assert_no_difference -> { OrganizationInvitation.count } do
        post "/api/v1/organizations/#{@organization.id}/invite_member",
             params: { organization_invitation: { email: "nobody-yet@example.com" } }, as: :json
      end
    end

    assert_denied_json
    assert_equal [ :can_add_member?, @organization, nil ], @policy.calls.sole
  end

  test "sending an invitation to someone with an account passes the account" do
    log_in_as @owner
    with_membership_policy(@policy) do
      post "/api/v1/organizations/#{@organization.id}/invite_member",
           params: { organization_invitation: { email: @invitee.email.upcase } }, as: :json
    end

    assert_denied_json
    assert_equal [ :can_add_member?, @organization, @invitee ], @policy.calls.sole
  end

  test "sending an invitation from settings, in HTML" do
    log_in_as @owner
    with_membership_policy(@policy) do
      assert_no_difference -> { OrganizationInvitation.count } do
        post organization_organization_settings_members_invite_path(@organization), params: { organization_invitation: { email: "nobody-yet@example.com" } }
      end
    end

    assert_response :redirect
    assert_equal REASON, flash[:danger]
  end

  test "sending an invitation from the organization's invitations endpoint" do
    log_in_as @owner
    with_membership_policy(@policy) do
      assert_no_difference -> { OrganizationInvitation.count } do
        post organization_organization_invitations_path(@organization),
             params: { organization_invitation: { email: "nobody-yet@example.com" } }, as: :json
      end
    end

    assert_denied_json
  end

  test "resending an invitation, from the API and settings" do
    invitation = invite
    expires_at = invitation.expires_at
    log_in_as @owner
    with_membership_policy(@policy) do
      post "/api/v1/organizations/#{@organization.id}/invitations/#{invitation.id}/resend", as: :json
      assert_denied_json

      post organization_organization_settings_resend_invitation_path(@organization, invitation_id: invitation.id), as: :json
      assert_denied_json
    end
    assert_equal expires_at.to_i, invitation.reload.expires_at.to_i
  end

  # Creating an organization

  test "creating an organization from the API, the web and onboarding" do
    log_in_as @owner
    with_membership_policy(@policy) do
      assert_no_difference -> { Organization.count } do
        post "/api/v1/organizations", params: { organization: { name: "Second Org" } }, as: :json
        assert_denied_json

        post organizations_path, params: { organization: { name: "Second Org" } }, as: :json
        assert_denied_json

        post "/onboarding/organizations/create", params: { organization: { name: "Second Org" } }, as: :json
        assert_denied_json

        post "/onboarding/organizations/create", params: { organization: { name: "Second Org" } }
        assert_redirected_to onboarding_organizations_path
        assert_equal REASON, flash[:danger]
      end
    end
    assert @policy.calls.all? { |call| call == [ :can_create_organization?, @owner ] }
  end

  test "the first account's setup is always allowed" do
    empty_database
    with_membership_policy(@policy) do
      post users_path, params: { user: { name: "Admin", email: "admin@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42" },
                                 organization: { name: "First Org" } }, as: :json
    end

    assert_response :success
    assert User.find_by!(email: "admin@example.com").member_of?(Organization.find_by!(name: "First Org"))
    assert_empty @policy.calls
  end

  # Imports, run by the operator

  test "a Slack import stops at the first person refused" do
    with_membership_policy(@policy) do
      error = assert_raises(SlackImport::Error) do
        SlackImport.new(organization: organizations(:two), path: Rails.root.join("test/fixtures/files/slack_export")).run
      end
      assert_includes error.message, REASON
    end
    assert_not @owner.member_of?(organizations(:two)), "Olive (test1@example.com, the first person) wasn't added"
  end

  test "a Parletto import stops at the first person refused" do
    dir = Dir.mktmpdir
    path = File.join(dir, "export.json")
    File.write(path, OrganizationExport.new(organization: @organization, user: @owner, base_url: "https://app.parletto.com").to_json)
    target = organizations(:two)
    with_membership_policy(@policy) do
      error = assert_raises(OrganizationImport::Error) { OrganizationImport.new(organization: target, path: path).run }
      assert_includes error.message, REASON
    end
    assert_not @owner.member_of?(target)
  ensure
    FileUtils.remove_entry(dir) if dir
  end
end
