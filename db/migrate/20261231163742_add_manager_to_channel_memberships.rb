# Channel managers (PCORE-980), as Slack's: a member with the creator's
# rights in that channel. Each channel's creator who is still in it becomes
# its first manager. Rolling back drops the column, and with it every
# manager but the creator, whose rights came from created_by_id before.
class AddManagerToChannelMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :channel_memberships, :manager, :boolean, default: false, null: false

    up_only do
      execute <<~SQL.squish
        UPDATE channel_memberships SET manager = TRUE
        WHERE EXISTS (
          SELECT 1 FROM channels
          WHERE channels.id = channel_memberships.channel_id
            AND channels.created_by_id = channel_memberships.user_id
        )
      SQL
    end
  end
end
