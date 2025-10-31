class AddMutedToChannelMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :channel_memberships, :muted, :boolean, default: false, null: false
  end
end
