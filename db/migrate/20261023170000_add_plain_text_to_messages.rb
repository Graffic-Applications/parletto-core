# PCORE-124: store each message's text without markup, so message search can
# match it with LIKE on both SQLite and PostgreSQL. Backfilled in batches so
# no step loads every message at once.
class AddPlainTextToMessages < ActiveRecord::Migration[8.1]
  BATCH_SIZE = 500

  def up
    add_column :messages, :plain_text, :text, null: false, default: ""
    Message.reset_column_information
    backfilled = backfill
    say "Backfilled plain text for #{backfilled} #{"message".pluralize(backfilled)}"
  end

  def down
    remove_column :messages, :plain_text
  end

  # Returns how many messages got their text
  def backfill
    backfilled = 0
    Message.unscoped.select(:id).in_batches(of: BATCH_SIZE) do |batch|
      bodies = ActionText::RichText
        .where(record_type: "Message", name: "content", record_id: batch.select(:id))
        .pluck(:record_id, :body)
      bodies.each do |message_id, body|
        next if body.blank?

        Message.where(id: message_id).update_all(plain_text: Message.plain_text_for(body.respond_to?(:to_html) ? body.to_html : body))
        backfilled += 1
      end
    end
    backfilled
  end
end
