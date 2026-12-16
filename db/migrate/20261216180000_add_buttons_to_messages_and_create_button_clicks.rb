class AddButtonsToMessagesAndCreateButtonClicks < ActiveRecord::Migration[8.1]
  def change
    # Up to 5 buttons a bot posts under its message:
    # [{ "id", "label", "style" }]. nil without buttons. See Message.
    add_column :messages, :buttons, :json

    # Each member's current choice on a message's buttons. A new choice
    # replaces the row, so ids only grow and the bot's feed reads them
    # with clicks_after.
    create_table :button_clicks do |t|
      t.references :message, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.string :button_id, null: false
      t.datetime :clicked_at, null: false
    end
    add_index :button_clicks, [ :message_id, :user_id ], unique: true
  end
end
