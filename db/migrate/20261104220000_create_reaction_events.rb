class CreateReactionEvents < ActiveRecord::Migration[8.1]
  def change
    # Reactions added to and removed from a bot's messages (PCORE-338), for
    # the bot event feed. Removing a reaction deletes its row, so the feed
    # can't read removals from reactions. Rows are never updated; the id is
    # the feed's cursor.
    create_table :reaction_events do |t|
      t.references :message, null: false, foreign_key: true
      t.references :user, null: false, foreign_key: true
      t.string :emoji, null: false
      t.string :action, null: false
      t.datetime :created_at, null: false
    end
  end
end
