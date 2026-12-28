# "Close conversation" on a DM takes it off that member's sidebar until a
# message arrives in it or they open it again (PCORE-827). Null, the
# default, is open: every existing DM stays in the sidebar.
class AddClosedAtToChannelMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :channel_memberships, :closed_at, :datetime
  end
end
