class CreateBotCommandsAndCommandInvocations < ActiveRecord::Migration[8.1]
  def change
    # Slash commands a bot registers: members see them after "/" in
    # channels and DMs the bot is in. A name belongs to one bot per
    # organization. See BotCommand.
    create_table :bot_commands do |t|
      t.references :bot, null: false, foreign_key: { on_delete: :cascade }
      t.references :organization, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :name, null: false
      t.string :args
      t.string :hint
      t.timestamps
    end
    add_index :bot_commands, [ :organization_id, :name ], unique: true

    # A member ran one of them; the bot reads these from its event feed
    # with commands_after. No message is posted.
    create_table :command_invocations do |t|
      t.references :bot, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.references :channel, null: false, foreign_key: { on_delete: :cascade }
      t.string :name, null: false
      t.text :text, null: false, default: ""
      t.datetime :created_at, null: false
    end
    add_index :command_invocations, [ :bot_id, :created_at, :id ]
  end
end
