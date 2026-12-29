# One comment in a document's comment thread (DocumentCommentThread): the
# first one opens it, the rest are replies. Plain text; "@Full Name" of a
# channel member mentions them (DocumentCommentNotifier).
class DocumentComment < ApplicationRecord
  MAX_BODY_LENGTH = 4000

  belongs_to :thread, class_name: "DocumentCommentThread", foreign_key: :document_comment_thread_id,
    inverse_of: :comments
  belongs_to :author, class_name: "User", optional: true

  normalizes :body, with: ->(body) { body.strip }

  validates :body, presence: true, length: { maximum: MAX_BODY_LENGTH }

  # Its author, or one who manages the channel (its creator or an owner)
  def deletable_by?(user, manages_channel:)
    return false if user.nil?

    author_id == user.id || manages_channel
  end
end
