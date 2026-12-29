# The JSON of a channel's documents (ChannelDocument) and their history, for
# the documents API and the old canvas API that reads the first one
module ChannelDocumentJson
  extend ActiveSupport::Concern

  private

  # The "before" check and the version a save names, both whole numbers
  def integer_param(name)
    Integer(params[name].to_s, 10, exception: false)
  end

  # Newest first, a page at a time: ?before=<version> for the next page
  def render_revisions(document)
    return render json: { success: true, revisions: [], has_more: false } unless document

    scope = document.revisions.includes(:editor).newest_first
    before = integer_param(:before)
    scope = scope.where(version: ...before) if before
    page = scope.limit(ChannelDocumentRevision::PAGE_SIZE + 1).to_a
    has_more = page.size > ChannelDocumentRevision::PAGE_SIZE
    page = page.first(ChannelDocumentRevision::PAGE_SIZE)

    render json: { success: true, revisions: page.map { |revision| revision_json(revision) }, has_more: has_more }
  end

  def render_revision(document)
    return not_found unless document

    revision = document.revisions.find(params[:revision_id])
    render json: { success: true, revision: revision_json(revision).merge(body: render_body(revision.body)) }
  end

  def revision_json(revision)
    {
      id: revision.id,
      version: revision.version,
      created_at: revision.created_at.iso8601,
      editor: person_json(revision.editor)
    }
  end

  def person_json(user)
    user && { id: user.id, name: user.name }
  end

  # Rendered like a message (ChannelDocument.render_html), without the
  # comment marks: the document API, the old canvas API and bots get the
  # HTML as it was written
  def render_body(rich_text)
    DocumentText.strip_marks(ChannelDocument.render_html(rich_text, current_organization))
  end
end
