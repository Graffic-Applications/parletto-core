# The away email (PCORE-491, AwayDigestJob): users.last_active_at is when the
# user last made a request or had Parletto open, away_digest_enabled their
# Settings → Notifications opt-out, and organization_memberships.
# away_digest_sent_at when the organization last emailed them.
#
# last_active_at starts from the sessions' last_seen_at, so the first run
# doesn't count everyone as away since forever. last_seen_at is written at
# most hourly, so that start is up to an hour early: the job only
# looks back to whichever is later, it or DIGEST_HOURS ago.
class AddAwayDigestToUsers < ActiveRecord::Migration[8.1]
  def up
    add_column :users, :last_active_at, :datetime
    add_column :users, :away_digest_enabled, :boolean, default: true, null: false
    add_column :organization_memberships, :away_digest_sent_at, :datetime

    execute <<~SQL
      UPDATE users SET last_active_at =
        (SELECT MAX(sessions.last_seen_at) FROM sessions WHERE sessions.user_id = users.id)
    SQL
  end

  def down
    remove_column :organization_memberships, :away_digest_sent_at
    remove_column :users, :away_digest_enabled
    remove_column :users, :last_active_at
  end
end
