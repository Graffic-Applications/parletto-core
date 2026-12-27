require "test_helper"

# "Send later" from the composer
class ScheduledMessageTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("scheduled-model@example.com", "Scheduled Model")
    @organization = create_organization("Scheduled Model Org")
    @channel = create_channel("scheduled-model-room")
    ChannelMembership.create!(user: @user, channel: @channel)
  end

  def schedule(at, content: "<div>Later</div>")
    ScheduledMessage.create!(user: @user, channel: @channel, content: content, send_at: at)
  end

  def build(at: 1.hour.from_now, content: "<div>Later</div>")
    ScheduledMessage.new(user: @user, channel: @channel, content: content, send_at: at)
  end

  test "send_at must be in the future and within a year" do
    assert build(at: 1.hour.from_now).valid?
    assert build(at: 30.seconds.ago).valid?, "allows a browser clock a little behind"
    assert_not build(at: 5.minutes.ago).valid?
    assert_not build(at: 13.months.from_now).valid?
    assert_not build(at: nil).valid?
  end

  test "a thread reply's root is a live root in its channel" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    reply = Message.create!(user: @user, channel: @channel, thread_root: root, content: "<div>Reply</div>")
    elsewhere = Message.create!(user: @user, channel: create_channel("scheduled-model-elsewhere"), content: "<div>Hi</div>")

    assert build.tap { |s| s.thread_root = root }.valid?
    assert_not build.tap { |s| s.thread_root = reply }.valid?
    assert_not build.tap { |s| s.thread_root = elsewhere }.valid?
    root.update_column(:deleted_at, Time.current)
    assert_not build.tap { |s| s.thread_root = root.reload }.valid?
  end

  test "content must be postable" do
    assert_not build(content: "").valid?
    assert_not build(content: "<div>   </div>").valid?
  end

  test "due means pending and at or past send_at" do
    soon = schedule(1.hour.from_now)
    later = schedule(3.hours.from_now)
    cancelled = schedule(1.hour.from_now).tap(&:cancel!)

    travel 61.minutes do
      assert_equal [ soon ], ScheduledMessage.due.to_a
      assert_equal [ soon, later ], ScheduledMessage.pending.soonest_first.to_a
    end
    assert_not cancelled.pending?
  end

  test "claim! wins once, and not before it is due" do
    scheduled = schedule(1.hour.from_now)
    assert_not scheduled.claim!

    travel 61.minutes do
      assert scheduled.claim!
      assert_not ScheduledMessage.find(scheduled.id).claim!
    end
    assert scheduled.sent_at.present?
  end

  test "leaving the channel or the organization cancels pending ones there" do
    other_channel = create_channel("scheduled-model-other")
    ChannelMembership.create!(user: @user, channel: other_channel)
    here = schedule(1.hour.from_now)
    there = ScheduledMessage.create!(user: @user, channel: other_channel, content: "<div>There</div>", send_at: 1.hour.from_now)

    ChannelMembership.find_by!(user: @user, channel: @channel).destroy!
    assert here.reload.cancelled_at.present?
    assert there.reload.pending?

    OrganizationMembership.find_by!(user: @user, organization: @organization).destroy!
    assert there.reload.cancelled_at.present?
  end

  test "excerpt is the plain text" do
    json = schedule(1.hour.from_now, content: "<div>Ship <strong>it</strong></div>").as_client_json
    assert_equal "Ship it", json[:excerpt]
    assert_equal @organization.id, json[:organization_id]
  end
end
