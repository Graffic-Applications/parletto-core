module Api
  module V1
    # The channel's canvas (ChannelCanvas) under its Canvas tab, and the
    # canvas's edit history. Scoped like the channel's messages: anyone who
    # can see the channel can read them (a public channel's preview too),
    # only its members can save; everyone else gets a 404. An archived
    # channel's canvas can be read but not changed.
    class ChannelCanvasesController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_visibility, only: [ :show, :revisions, :revision ]
      before_action :require_channel_membership, only: [ :update ]
      before_action :require_unarchived_channel, only: [ :update ]

      def show
        render json: { success: true, canvas: canvas_json(@channel.canvas) }
      end

      # PUT { body, version }: version is the one the edit started from
      def update
        base_version = Integer(params[:version].to_s, 10, exception: false)
        if base_version.nil? || base_version.negative?
          return render json: { errors: [ "version must be the canvas version the edit started from" ] },
            status: :unprocessable_entity
        end
        unless params[:body].is_a?(String)
          return render json: { errors: [ "body must be the canvas's HTML" ] }, status: :unprocessable_entity
        end

        canvas = ChannelCanvas.save_edit!(channel: @channel, user: current_user, body: params[:body],
          base_version: base_version)
        canvas.broadcast_update
        render json: { success: true, canvas: canvas_json(canvas) }
      rescue ActiveRecord::StaleObjectError
        render json: {
          error: "Someone else saved the canvas since you started editing",
          canvas: canvas_json(@channel.reload.canvas)
        }, status: :conflict
      end

      # Newest first, a page at a time: ?before=<version> for the next page
      def revisions
        canvas = @channel.canvas
        return render json: { success: true, revisions: [], has_more: false } unless canvas

        scope = canvas.revisions.includes(:editor).newest_first
        before = Integer(params[:before].to_s, 10, exception: false)
        scope = scope.where(version: ...before) if before
        page = scope.limit(ChannelCanvasRevision::PAGE_SIZE + 1).to_a
        has_more = page.size > ChannelCanvasRevision::PAGE_SIZE
        page = page.first(ChannelCanvasRevision::PAGE_SIZE)

        render json: { success: true, revisions: page.map { |revision| revision_json(revision) }, has_more: has_more }
      end

      def revision
        canvas = @channel.canvas or return not_found
        revision = canvas.revisions.find(params[:revision_id])

        render json: {
          success: true,
          revision: revision_json(revision).merge(body: render_body(revision.body))
        }
      end

      private

      def require_unarchived_channel
        return unless @channel.archived?

        render json: { error: "This channel is archived, so its canvas can't be changed" }, status: :forbidden
      end

      # A channel without a canvas yet is an empty one at version 0
      def canvas_json(canvas)
        {
          channel_id: @channel.id,
          version: canvas&.lock_version || 0,
          body: canvas ? render_body(canvas.body) : "",
          last_edited_by: person_json(canvas&.last_edited_by),
          updated_at: canvas&.updated_at&.iso8601
        }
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

      # Rendered like a message: Action Text's sanitizer, then files and
      # mentions as the message list shows them
      def render_body(rich_text)
        return "" if rich_text&.body.nil?

        ApplicationController.helpers.highlight_mentions(rich_text, organization: current_organization)
      end
    end
  end
end
