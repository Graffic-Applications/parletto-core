require "test_helper"
require "test_helpers/web_push_test_helper"
require "test_helpers/native_push_test_helper"

# "You were invited to join <Org>" on the invitee's devices: Web Push to
# their browsers, APNs/FCM to their apps, through the push services stubbed.
# Invitations go through the API as from the members settings page.
class OrganizationInvitationPushJobTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper
  include WebPushTestHelper
  include NativePushTestHelper

  setup do
    NativePush.reset!
    @created_objects = []
    @user = create_user("push-inviter@example.com", "Olive Owner")
    @organization = create_organization("Acme")
    @invitee = create_user("push-invitee@example.com", "Ivy Invitee")
    @browser = subscribe_device(@invitee)
    log_in_as(@user)
  end

  teardown do
    NativePush.reset!
  end

  test "inviting an existing account pushes to their browser, opening the inbox" do
    pushes = deliver { invite(@invitee.email) }

    assert_equal [ @browser.endpoint ], pushes.map(&:url)
    invitation = @organization.organization_invitations.sole
    assert_equal({
      "title" => "You were invited to join Acme",
      "body" => "Olive Owner invited you to Acme. Tap to accept or decline.",
      "tag" => "invitation-#{invitation.id}",
      "url" => "/notifications",
      "badge" => 0
    }, push_payload(pushes.sole))
  end

  test "it reaches their iPhone and Android app too" do
    iphone = register_native_device(@invitee, platform: "ios")
    android = register_native_device(@invitee, platform: "android")

    requests = capture_native_pushes { deliver { invite(@invitee.email) } }

    assert_equal [ [ "android", android.token ], [ "ios", iphone.token ] ], requests.map { |r| [ r.platform, r.token ] }.sort
    apns = requests.find { |r| r.platform == "ios" }.json
    assert_equal "You were invited to join Acme", apns.dig("aps", "alert", "title")
    assert_equal "/notifications", apns["url"]
  end

  test "a resend pushes again; an email without an account pushes nothing" do
    deliver { invite(@invitee.email) }
    invitation = @organization.organization_invitations.sole

    pushes = deliver { post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json }
    assert_equal [ @browser.endpoint ], pushes.map(&:url)

    assert_empty deliver { invite("no-account-yet@example.com") }
  end

  test "nothing while the invitee paused notifications" do
    @invitee.update!(notifications_paused_until: 1.hour.from_now)

    assert_empty deliver { invite(@invitee.email) }
  end

  test "nothing once the invitation was answered, rescinded or read before the job ran" do
    clear_enqueued_jobs
    invite(@invitee.email)
    invitation = @organization.organization_invitations.sole
    notification = UserNotification.find_by!(organization_invitation: invitation)

    notification.update!(read_at: Time.current)
    assert_empty capture_pushes { perform_enqueued_jobs(only: OrganizationInvitationPushJob) }

    notification.update!(read_at: nil)
    invitation.update!(accepted_at: Time.current)
    assert_empty capture_pushes { OrganizationInvitationPushJob.perform_now(notification) }
  end

  private

  def invite(email)
    post invite_member_api_v1_organization_path(@organization),
      params: { organization_invitation: { email: email } }, as: :json
    assert_response :success
  end

  # Runs the block and then the push jobs it enqueued, recording pushes
  def deliver
    clear_enqueued_jobs
    capture_pushes do
      yield
      perform_enqueued_jobs(only: OrganizationInvitationPushJob)
    end
  end
end
