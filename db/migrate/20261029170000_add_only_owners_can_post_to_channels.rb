# Announcement channels (PCORE-248): only organization owners post to the channel timeline.
class AddOnlyOwnersCanPostToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :only_owners_can_post, :boolean, default: false, null: false
  end
end
