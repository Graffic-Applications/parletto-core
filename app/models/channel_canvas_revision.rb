# One save of a channel's canvas (ChannelCanvas): the body as saved, who
# saved it and the version it became. The editor is nil once their account
# is gone.
class ChannelCanvasRevision < ApplicationRecord
  PAGE_SIZE = 20

  belongs_to :channel_canvas
  belongs_to :editor, class_name: "User", optional: true

  has_rich_text :body

  validates :version, presence: true

  scope :newest_first, -> { order(version: :desc) }
end
