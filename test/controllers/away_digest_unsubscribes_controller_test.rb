require "test_helper"

# The away email's "Stop these emails" link: works signed out, the GET only
# asks, the POST turns users.away_digest_enabled off
class AwayDigestUnsubscribesControllerTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @user = create_user("digest-unsubscribe@example.com", "Una Subscribe")
    @token = @user.away_digest_unsubscribe_token
  end

  test "opening the link signed out asks and changes nothing" do
    get away_digest_unsubscribe_path(@token)

    assert_response :success
    assert_includes response.body, "Stop the away emails?"
    assert_includes response.body, @user.email
    assert @user.reload.away_digest_enabled
  end

  test "the button turns the email off without signing in" do
    post away_digest_unsubscribe_path(@token)

    assert_response :success
    assert_includes response.body, "You won't get these emails anymore"
    assert_not @user.reload.away_digest_enabled
  end

  test "a mail client's one-click POST turns it off" do
    post away_digest_unsubscribe_path(@token), params: { "List-Unsubscribe" => "One-Click" }

    assert_response :success
    assert_not @user.reload.away_digest_enabled
  end

  test "a tampered or other-purpose token is refused" do
    get away_digest_unsubscribe_path("#{@token}x")
    assert_response :not_found
    assert_includes response.body, "This link is not valid"

    post away_digest_unsubscribe_path(@user.signed_id(purpose: :something_else))
    assert_response :not_found
    assert @user.reload.away_digest_enabled
  end

  test "a deleted account's link does nothing" do
    @user.update_column(:deleted_at, Time.current)

    post away_digest_unsubscribe_path(@token)

    assert_response :not_found
  end

  # The other half of being away: requests mark the user active (AwayDigestJob)
  test "a signed-in request marks the user active, at most every five minutes" do
    freeze_time
    log_in_as(@user)
    @user.update_column(:last_active_at, 1.hour.ago)

    get user_settings_notifications_path
    assert_equal Time.current, @user.reload.last_active_at

    travel 1.minute
    get user_settings_notifications_path
    assert_equal 1.minute.ago, @user.reload.last_active_at
  end
end
