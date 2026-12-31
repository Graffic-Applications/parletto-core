# "Include a preview of the message in each notification" (PCORE-976): off,
# the user's pushes and in-app notifications say who wrote and where, never
# the text
class AddNotificationPreviewsToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :notification_previews, :boolean, default: true, null: false
  end
end
