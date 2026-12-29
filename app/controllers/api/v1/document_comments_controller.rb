module Api
  module V1
    # Comments anchored to a stretch of a channel document's text
    # (DocumentCommentThread): the side panel next to an open document.
    # Anyone who can see the channel reads them, as they read the document;
    # its members comment, reply, resolve and reopen; a comment is deleted
    # by its author, the channel's creator or an owner. An archived channel's
    # comments can be read but not changed. Bots in the channel read,
    # comment, reply, resolve and reopen with their token as members do;
    # deleting a comment is for people only.
    #
    # Each change goes to the channel as "document_comment" { channel_id,
    # document_id, thread_id, kind: created|replied|resolved|reopened|deleted }
    # so an open document refetches its comments. A new comment is also
    # an event for the bots in the channel (GET /api/v1/bot/events) and for
    # the outgoing webhooks that chose it (OutgoingWebhookJob).
    class DocumentCommentsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_visibility, only: [ :index ]
      before_action :require_channel_membership, except: [ :index ]
      before_action :require_unarchived_channel, except: [ :index ]
      before_action :set_document
      before_action :set_thread, except: [ :index, :create ]

      # Threads newest first with their comments, the open ones only unless
      # ?resolved=true
      def index
        threads = @document.comment_threads.newest_first.includes(:author, :resolved_by, comments: :author)
        threads = threads.unresolved unless ActiveModel::Type::Boolean.new.cast(params[:resolved])
        text = @document.document_text
        render json: { success: true, threads: threads.map { |thread| thread_json(thread, text) } }
      end

      # POST { quoted_text, start_offset, end_offset, body }: offsets in the
      # document's displayed text, in UTF-16 code units
      def create
        quoted_text = params[:quoted_text]
        start_offset = integer_param(:start_offset)
        end_offset = integer_param(:end_offset)
        unless quoted_text.is_a?(String) && quoted_text.present? && start_offset && end_offset
          return render_errors("send quoted_text with its start_offset and end_offset")
        end
        return unless (body = body_param)

        text = @document.document_text
        unless text.text.include?(quoted_text)
          return render_errors("quoted_text isn't in the document; reload it and select again")
        end

        thread = DocumentCommentThread.new(channel_document: @document, author: current_user,
          quoted_text: quoted_text, start_offset: start_offset, end_offset: end_offset)
        comment = thread.comments.build(author: current_user, body: body)
        return render_errors(*thread.errors.full_messages, *comment.errors.full_messages) unless thread.valid? && comment.valid?

        thread.save!
        @document.wrap_comment_marks!([ [ thread.id, thread.quoted_text, thread.start_offset ] ])
        after_change(thread, "created", comment: comment)
        render json: { success: true, thread: thread_json(thread.reload, @document.document_text) }, status: :created
      end

      # POST { body }
      def replies
        return unless (body = body_param)

        comment = @thread.comments.build(author: current_user, body: body)
        return render_errors(*comment.errors.full_messages) unless comment.save

        @thread.touch
        after_change(@thread, "replied", comment: comment)
        render json: { success: true, thread: thread_json(@thread.reload, @document.document_text) }, status: :created
      end

      # PATCH { resolved: true|false }
      def update
        resolved = ActiveModel::Type::Boolean.new.cast(params[:resolved])
        return render_errors("send resolved: true or false") if params[:resolved].nil? || resolved.nil?

        if resolved != @thread.resolved?
          @thread.update!(resolved_at: resolved ? Time.current : nil, resolved_by: resolved ? current_user : nil)
          # A reopened thread's text may have moved meanwhile
          @document.relocate_comment_threads! unless resolved
          after_change(@thread, resolved ? "resolved" : "reopened")
        end
        render json: { success: true, thread: thread_json(@thread.reload, @document.document_text) }
      end

      # DELETE …/comments/:thread_id/comments/:id: the author's own, or any
      # for one who manages the channel. The thread goes with its last one.
      def destroy_comment
        comment = @thread.comments.find(params[:id])
        unless comment.deletable_by?(current_user, manages_channel: manages_channel?)
          return render json: { error: "Only its author, the channel's creator or an owner can delete a comment" },
            status: :forbidden
        end

        comment.destroy!
        thread_deleted = !@thread.comments.exists?
        @thread.destroy! if thread_deleted
        broadcast(@thread, "deleted")
        render json: { success: true, thread_deleted: thread_deleted }
      end

      private

      def set_document
        @document = @channel.documents.find(params[:document_id])
      end

      def set_thread
        @thread = @document.comment_threads.find(params[:thread_id])
      end

      def require_unarchived_channel
        return unless @channel.archived?

        render json: { error: "This channel is archived, so its documents' comments can't be changed" }, status: :forbidden
      end

      def integer_param(name)
        Integer(params[name].to_s, 10, exception: false)
      end

      # The comment's text, or nil after rendering the error
      def body_param
        body = params[:body]
        return body if body.is_a?(String) && body.strip.present?

        render_errors("body must be the comment's text")
        nil
      end

      def render_errors(*errors)
        render json: { errors: errors }, status: :unprocessable_entity
      end

      def after_change(thread, kind, comment: nil)
        if comment
          DocumentCommentNotifier.notify(comment)
          OutgoingWebhookJob.enqueue_for_document_comment(comment, base_url: request.base_url)
        end
        broadcast(thread, kind)
      end

      def broadcast(thread, kind)
        @channel.broadcast_to_recipients({
          type: "document_comment",
          channel_id: @channel.id,
          document_id: @document.id,
          thread_id: thread.id,
          kind: kind
        })
      end

      def manages_channel?
        return @manages_channel if defined?(@manages_channel)

        @manages_channel = ChannelDocument.channel_managed_by?(@channel, current_user)
      end

      def thread_json(thread, text)
        range = thread.locate(text)
        {
          id: thread.id,
          document_id: thread.channel_document_id,
          quoted_text: thread.quoted_text,
          start_offset: range ? range[0] : thread.start_offset,
          end_offset: range ? range[1] : thread.end_offset,
          # false: the quoted text was changed or deleted
          anchored: range.present?,
          resolved: thread.resolved?,
          resolved_at: thread.resolved_at&.iso8601,
          resolved_by: person_json(thread.resolved_by),
          author: person_json(thread.author),
          created_at: thread.created_at.iso8601,
          comments: thread.comments.map { |comment| comment_json(comment) }
        }
      end

      def comment_json(comment)
        {
          id: comment.id,
          body: comment.body,
          author: person_json(comment.author),
          created_at: comment.created_at.iso8601,
          can_delete: comment.deletable_by?(current_user, manages_channel: manages_channel?)
        }
      end

      def person_json(user)
        user && { id: user.id, name: user.name }
      end
    end
  end
end
