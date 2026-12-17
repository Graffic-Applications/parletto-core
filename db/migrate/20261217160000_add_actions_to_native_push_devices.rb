# Whether the app on the device draws its own notifications with Reply and
# Mark as read (PCORE-693): FCM then sends it a data-only message
class AddActionsToNativePushDevices < ActiveRecord::Migration[8.1]
  def change
    add_column :native_push_devices, :actions, :boolean, default: false, null: false
  end
end
