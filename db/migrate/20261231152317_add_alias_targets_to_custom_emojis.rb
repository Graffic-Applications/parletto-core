# Custom emoji aliases (PCORE-979): a row with alias_target_id is another
# name for one of the organization's custom emoji, a row with alias_emoji
# another name for a standard emoji ("👍"). Neither has an image. Deleting
# the custom emoji deletes its aliases.
class AddAliasTargetsToCustomEmojis < ActiveRecord::Migration[8.1]
  def change
    add_reference :custom_emojis, :alias_target, foreign_key: { to_table: :custom_emojis, on_delete: :cascade }
    add_column :custom_emojis, :alias_emoji, :string
  end
end
