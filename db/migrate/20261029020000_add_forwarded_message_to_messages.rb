class AddForwardedMessageToMessages < ActiveRecord::Migration[8.1]
  def change
    add_reference :messages, :forwarded_message, foreign_key: { to_table: :messages, on_delete: :nullify }
  end
end
