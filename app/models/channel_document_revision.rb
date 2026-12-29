# One save of a channel's document (ChannelDocument): the body as saved, who
# saved it and the version it became. The editor is nil once their account
# is gone.
class ChannelDocumentRevision < ApplicationRecord
  PAGE_SIZE = 20

  belongs_to :channel_document
  belongs_to :editor, class_name: "User", optional: true

  has_rich_text :body

  validates :version, presence: true

  scope :newest_first, -> { order(version: :desc) }
end
