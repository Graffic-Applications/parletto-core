module Api
  module V1
    # Legacy: the channel's one canvas from before documents. It is now the
    # channel's first document (ChannelDocument, by creation), so clients and
    # bots written for the canvas keep working; ChannelDocumentsController
    # has the rest. A channel without documents reads as an empty canvas at
    # version 0, and its first save makes a document titled "Canvas".
    # Scoped like the channel's messages: anyone who can see the channel can
    # read it (a public channel's preview too), only its members can save;
    # everyone else gets a 404. An archived channel's canvas can be read but
    # not changed.
    class ChannelCanvasesController < BaseController
      include ChannelDocumentJson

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
        base_version = integer_param(:version)
        if base_version.nil? || base_version.negative?
          return render json: { errors: [ "version must be the canvas version the edit started from" ] },
            status: :unprocessable_entity
        end
        unless params[:body].is_a?(String)
          return render json: { errors: [ "body must be the canvas's HTML" ] }, status: :unprocessable_entity
        end

        canvas = ChannelDocument.save_canvas_edit!(channel: @channel, user: current_user, body: params[:body],
          base_version: base_version)
        canvas.broadcast_update
        render json: { success: true, canvas: canvas_json(canvas) }
      rescue ActiveRecord::StaleObjectError
        render json: {
          error: "Someone else saved the canvas since you started editing",
          canvas: canvas_json(@channel.reload.canvas)
        }, status: :conflict
      end

      def revisions
        render_revisions(@channel.canvas)
      end

      def revision
        render_revision(@channel.canvas)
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
    end
  end
end
