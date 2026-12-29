# How messages are laid out for the user (PCORE-864): "clean" (avatars, the
# name above the text) or "compact" (no avatars, the name inline); null is clean
class AddMessageDisplayToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :message_display, :string
  end
end
