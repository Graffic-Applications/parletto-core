require "test_helper"

# The daily cleanup (config/recurring.yml) also unsubscribes the devices of
# the sessions it deletes, so they stop getting Web Pushes (PCORE-299)
class CleanupExpiredSessionsJobTest < ActiveJob::TestCase
  setup do
    @user = users(:one)
  end

  test "deletes expired sessions and their push subscriptions, keeping active ones" do
    expired = @user.sessions.create!(user_agent: "Lost laptop", ip_address: "127.0.0.1", last_seen_at: 31.days.ago)
    active = @user.sessions.create!(user_agent: "Phone", ip_address: "127.0.0.1", last_seen_at: 1.day.ago)
    lost = PushSubscription.create!(user: @user, session: expired, endpoint: "https://push.example.com/lost", p256dh: "k", auth: "a")
    kept = PushSubscription.create!(user: @user, session: active, endpoint: "https://push.example.com/phone", p256dh: "k", auth: "a")

    CleanupExpiredSessionsJob.perform_now

    assert_not Session.exists?(expired.id)
    assert_not PushSubscription.exists?(lost.id)
    assert Session.exists?(active.id)
    assert PushSubscription.exists?(kept.id)
  end
end
