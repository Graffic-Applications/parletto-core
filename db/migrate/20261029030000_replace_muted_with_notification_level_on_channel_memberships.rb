# Per-channel notification level (PCORE-228): "all" (default), "mentions"
# or "muted". It takes the place of the muted flag, so muted rows carry over.
class ReplaceMutedWithNotificationLevelOnChannelMemberships < ActiveRecord::Migration[8.1]
  def up
    add_column :channel_memberships, :notification_level, :string, default: "all", null: false
    execute "UPDATE channel_memberships SET notification_level = 'muted' WHERE muted = #{connection.quoted_true}"
    remove_column :channel_memberships, :muted
  end

  def down
    add_column :channel_memberships, :muted, :boolean, default: false, null: false
    execute "UPDATE channel_memberships SET muted = #{connection.quoted_true} WHERE notification_level = 'muted'"
    remove_column :channel_memberships, :notification_level
  end
end
