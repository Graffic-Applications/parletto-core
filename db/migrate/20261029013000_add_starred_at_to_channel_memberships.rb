class AddStarredAtToChannelMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :channel_memberships, :starred_at, :datetime
  end
end
