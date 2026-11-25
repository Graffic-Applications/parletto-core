require "test_helper"

# SQLite plans without statistics until something analyzes the database
# (PCORE-551): the unread mention counts and the Threads badge then read every
# message through index_messages_on_deleted_at
class OptimizeDatabaseJobTest < ActiveJob::TestCase
  setup do
    skip "PostgreSQL keeps its own statistics" unless ActiveRecord::Base.connection.adapter_name == "SQLite"
    @user = users(:one)
    channel = channels(:one)
    now = Time.current
    ids = Message.insert_all!(Array.new(300) { |i|
      { channel_id: channel.id, user_id: users(:two).id, created_at: now - i.minutes, updated_at: now }
    }).rows.flatten
    Mention.insert_all!(ids.first(10).map { |id| { message_id: id, user_id: @user.id, created_at: now, updated_at: now } })
  end

  test "analyzes the database, so the scan starts from the mentions, not from every message" do
    assert_match(/SEARCH messages USING INDEX index_messages_on_deleted_at/, plan, "already planned with statistics")

    OptimizeDatabaseJob.perform_now

    assert ActiveRecord::Base.connection.select_value("SELECT COUNT(*) FROM sqlite_stat1 WHERE tbl = 'messages'").positive?
    after = plan
    assert_no_match(/index_messages_on_deleted_at/, after)
    assert_match(/SEARCH messages USING INTEGER PRIMARY KEY/, after)
  end

  test "runs on a recurring schedule in production" do
    tasks = YAML.load_file(Rails.root.join("config/recurring.yml")).fetch("production")
    task = tasks.values.find { |t| t["class"] == "OptimizeDatabaseJob" }

    assert task, "OptimizeDatabaseJob is not scheduled"
    assert task["schedule"].present?
  end

  private

  # The scan in User.unread_mention_counts, for the members of a channel
  def plan
    since = 1.hour.ago
    Mention.joins(:message).merge(Message.not_deleted)
      .where(User.user_ids_in(Mention, [ @user.id ] + Array.new(19) { |i| 1_000_000 + i }))
      .where("mentions.created_at > ?", since).where("messages.created_at > ?", since)
      .explain.inspect
  end
end
