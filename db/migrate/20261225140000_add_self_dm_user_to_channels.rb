# A DM with yourself, Slack's notes to self (PCORE-730): the person it
# belongs to, one per person per organization. A DM left with one member
# because the other left the organization is not one.
class AddSelfDmUserToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :self_dm_user_id, :integer
    add_index :channels, [ :organization_id, :self_dm_user_id ], unique: true, where: "self_dm_user_id IS NOT NULL"
  end
end
