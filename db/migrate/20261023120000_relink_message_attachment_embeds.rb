# PCORE-94: link files uploaded from the composer to the messages they were
# posted in, so the channel checks on files apply to them. Safe to run again;
# see AttachmentEmbedBackfill.
class RelinkMessageAttachmentEmbeds < ActiveRecord::Migration[8.1]
  def up
    AttachmentEmbedBackfill.run(logger: ->(message) { say message })
  end

  def down
    # The embeds are correct data, not something to undo
  end
end
