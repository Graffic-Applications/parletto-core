require "test_helper"

# Message.thread_ids_by_newest_reply lists the roots a user wrote or
# replied to that have a reply left, newest reply first; Message.involving
# with with_live_reply is the same check root by root.
class MessageThreadsInvolvingTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("threads-model-me@example.com", "Threads Me")
    @other = create_user("threads-model-other@example.com", "Threads Other")
    @organization = create_organization("Threads Model Org")
    @channel = create_channel("threads-model")
  end

  def post(text, user: @other, root: nil, at: Time.current)
    travel_to(at) { Message.create!(user: user, channel: @channel, thread_root: root, content: "<div>#{text}</div>") }
  end

  def threads
    listed = Message.find(Message.thread_ids_by_newest_reply(@user, Channel.all))
    checked = Message.not_deleted.where(thread_root_id: nil).involving(@user).with_live_reply
    assert_equal listed.map(&:id).sort, checked.ids.sort, "both ways agree"
    listed
  end

  test "roots the user started or replied to, with a reply, newest reply first" do
    started = post("Mine", user: @user, at: 3.hours.ago)
    post("Reply to mine", root: started, at: 2.hours.ago)
    joined = post("Theirs", at: 3.hours.ago)
    post("My reply", user: @user, root: joined, at: 1.hour.ago)
    post("Later reply", root: joined, at: 10.minutes.ago)
    post("Not mine", at: 3.hours.ago).tap { |root| post("Someone replies", root: root) }
    post("Mine without replies", user: @user)

    assert_equal [ joined, started ], threads
  end

  test "deleted replies and roots do not count" do
    root = post("Mine", user: @user, at: 1.hour.ago)
    post("Gone", root: root).update!(deleted_at: Time.current)
    assert_empty threads

    other_root = post("Theirs")
    post("My reply, deleted", user: @user, root: other_root).update!(deleted_at: Time.current)
    post("Another reply", root: other_root)
    assert_empty threads, "a deleted reply does not make the user a participant"

    kept = post("Mine again", user: @user)
    post("Reply", root: kept)
    kept.update!(deleted_at: Time.current)
    assert_empty threads
  end
end
