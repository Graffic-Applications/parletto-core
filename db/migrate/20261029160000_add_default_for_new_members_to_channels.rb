# Owners mark public channels every new member joins, on top of General (PCORE-247).
class AddDefaultForNewMembersToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :default_for_new_members, :boolean, default: false, null: false
  end
end
