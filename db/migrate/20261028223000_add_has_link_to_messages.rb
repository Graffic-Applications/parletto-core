# PCORE-205: whether a message has an http(s) link, for the `has:link` search
# filter. Stored because plain_text keeps a link's label, not its href.
# Backfilled in batches, looking only at bodies that mention http at all.
class AddHasLinkToMessages < ActiveRecord::Migration[8.1]
  BATCH_SIZE = 500

  def up
    add_column :messages, :has_link, :boolean, null: false, default: false
    Message.reset_column_information
    backfilled = backfill
    say "Marked #{backfilled} #{"message".pluralize(backfilled)} as having a link"
  end

  def down
    remove_column :messages, :has_link
  end

  # Returns how many messages got the flag
  def backfill
    backfilled = 0
    Message.unscoped.select(:id).in_batches(of: BATCH_SIZE) do |batch|
      bodies = ActionText::RichText
        .where(record_type: "Message", name: "content", record_id: batch.select(:id))
        .where("LOWER(body) LIKE ?", "%http%")
        .pluck(:record_id, :body)
      ids = bodies.filter_map do |message_id, body|
        message_id if LinkPreview.first_url_in(body.respond_to?(:to_html) ? body.to_html : body.to_s)
      end
      Message.where(id: ids).update_all(has_link: true) if ids.any?
      backfilled += ids.size
    end
    backfilled
  end
end
