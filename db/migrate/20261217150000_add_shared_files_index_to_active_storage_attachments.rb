class AddSharedFilesIndexToActiveStorageAttachments < ActiveRecord::Migration[8.1]
  def change
    # The Files page (Message::SharedFiles) walks the rich texts' embeds
    # newest first: record_type and name fixed, id descending, so a page reads
    # only as many attachments as it shows instead of sorting all of them
    add_index :active_storage_attachments, [ :record_type, :name, :id ],
      name: "index_active_storage_attachments_on_record_type_name_id"
  end
end
