# A comment on a channel document (DocumentComment) as an event, the same for
# a bot's GET /api/v1/bot/events and for outgoing webhooks:
# "document.comment.created" for the comment that opened its thread,
# "document.comment.replied" for the rest.
class DocumentCommentEventPresenter
  CREATED = "document.comment.created".freeze
  REPLIED = "document.comment.replied".freeze
  EVENTS = [ CREATED, REPLIED ].freeze

  # +first_comment_ids+: the id of each thread's first comment, by thread
  # id, for a page of comments in one query (first_comment_ids_for)
  def self.present(comment, base_url:, first_comment_ids: nil)
    thread = comment.thread
    document = thread.channel_document
    first_id = first_comment_ids ? first_comment_ids[thread.id] : thread.comments.first&.id
    {
      event: first_id == comment.id ? CREATED : REPLIED,
      document_id: document.id,
      document_title: document.title,
      channel_id: document.channel_id,
      thread_id: thread.id,
      comment_id: comment.id,
      quoted_text: thread.quoted_text,
      text: comment.body,
      author: comment.author && { id: comment.author.id, name: comment.author.name },
      url: url_for(document, thread, base_url),
      created_at: comment.created_at.iso8601(6)
    }
  end

  def self.first_comment_ids_for(comments)
    thread_ids = comments.map(&:document_comment_thread_id).uniq
    return {} if thread_ids.empty?

    DocumentComment.where(document_comment_thread_id: thread_ids).group(:document_comment_thread_id).minimum(:id)
  end

  # The document open on its thread in the web app: the query opens it (as
  # a push notification's link does), the fragment names the thread
  def self.url_for(document, thread, base_url)
    "#{base_url.to_s.chomp("/")}/organizations/#{document.organization_id}/channels/#{document.channel_id}" \
      "?tab=docs&doc=#{document.id}&comment=#{thread.id}#comment-#{thread.id}"
  end
end
