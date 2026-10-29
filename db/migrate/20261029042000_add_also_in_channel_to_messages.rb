# A thread reply sent with "Also send to #channel" (PCORE-230) shows in the
# channel's timeline too
class AddAlsoInChannelToMessages < ActiveRecord::Migration[8.1]
  def change
    add_column :messages, :also_in_channel, :boolean, default: false, null: false
  end
end
