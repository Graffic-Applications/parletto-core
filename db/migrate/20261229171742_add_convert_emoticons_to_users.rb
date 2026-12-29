# Whether the composer turns typed emoticons into emoji, ":)" into 🙂
# (PCORE-865): null is the default, on; false turns it off
class AddConvertEmoticonsToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :convert_emoticons, :boolean
  end
end
