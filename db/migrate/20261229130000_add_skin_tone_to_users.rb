# The skin tone every emoji picker and the quick reactions use (PCORE-843):
# one of emoji-picker-react's tone codes ("1f3fb" to "1f3ff"); null is the
# default yellow
class AddSkinToneToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :skin_tone, :string
  end
end
