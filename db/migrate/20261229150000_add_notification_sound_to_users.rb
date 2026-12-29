# Whether a desktop/web tab plays a sound for a message that notifies the
# user (PCORE-846): null is the default, on; false turns it off
class AddNotificationSoundToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :notification_sound, :boolean
  end
end
