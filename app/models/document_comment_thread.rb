# Comments on a stretch of a channel document's text, as in Google Docs:
# someone selects text, comments, and others reply, then resolve it. The
# anchor is the quoted text and where it was, as offsets into the document's
# displayed text (DocumentText), plus a <mark data-comment-id> around it in
# the stored HTML when the quote sits in one text node. After an edit the
# anchor is found again by the mark, else by the nearest occurrence of the
# quote; when neither is there the thread stays, shown as "original text
# changed" with its quote (#locate gives nil).
class DocumentCommentThread < ApplicationRecord
  MAX_QUOTE_LENGTH = 2000

  belongs_to :channel_document
  belongs_to :author, class_name: "User", optional: true
  belongs_to :resolved_by, class_name: "User", optional: true
  has_many :comments, -> { order(:created_at, :id) }, class_name: "DocumentComment",
    inverse_of: :thread, dependent: :destroy

  validates :quoted_text, presence: true, length: { maximum: MAX_QUOTE_LENGTH }
  validates :start_offset, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :end_offset, numericality: { only_integer: true, greater_than: :start_offset }

  scope :unresolved, -> { where(resolved_at: nil) }
  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  def resolved?
    resolved_at.present?
  end

  # [start_offset, end_offset] in +document_text+ (DocumentText), or nil
  def locate(document_text)
    document_text.locate(thread_id: id, quoted_text: quoted_text, near_offset: start_offset)
  end

  # Who hears of a new comment in it: whoever wrote in it, by id
  def participant_ids
    # Unordered: PostgreSQL refuses DISTINCT with the association's order
    comments.unscope(:order).where.not(author_id: nil).distinct.pluck(:author_id)
  end
end
