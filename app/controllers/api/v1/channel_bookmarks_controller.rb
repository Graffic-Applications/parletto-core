module Api
  module V1
    # The bookmarks bar under a channel's header. Scoped like pins:
    # anyone who can see the channel can list them, only its members can add,
    # edit or remove bookmarks; everyone else gets a 404. An archived
    # channel's bookmarks can be read but not changed.
    class ChannelBookmarksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      # Listed in a public channel's preview too
      before_action :require_channel_visibility, only: [ :index ]
      before_action :require_channel_membership, except: [ :index ]
      before_action :require_unarchived_channel, only: [ :create, :update, :destroy ]
      before_action :set_bookmark, only: [ :update, :destroy ]

      def index
        bookmarks = @channel.channel_bookmarks.includes(:created_by).ordered
        render json: { success: true, bookmarks: bookmarks.map(&:as_client_json) }
      end

      def create
        bookmark = @channel.channel_bookmarks.create!(bookmark_params.merge(created_by: current_user))
        ChannelBookmark.broadcast_change(channel: @channel)
        render json: { success: true, bookmark: bookmark.as_client_json }, status: :created
      end

      # position moves the bookmark to that place in the bar, 0 being first
      def update
        position = params[:position]
        if position.present? && !position.to_s.match?(/\A\d+\z/)
          return render json: { success: false, errors: [ "Position must be a whole number of 0 or more" ] }, status: :unprocessable_entity
        end

        ChannelBookmark.transaction do
          @bookmark.update!(bookmark_params) if bookmark_params.present?
          @bookmark.move_to(position.to_i) if position.present?
        end
        ChannelBookmark.broadcast_change(channel: @channel)
        render json: { success: true, bookmark: @bookmark.as_client_json }
      end

      def destroy
        @bookmark.destroy!
        ChannelBookmark.broadcast_change(channel: @channel)
        render json: { success: true }
      end

      private

      def bookmark_params
        params.permit(:title, :url)
      end

      def set_bookmark
        @bookmark = @channel.channel_bookmarks.find(params[:id])
      end

      def require_unarchived_channel
        return unless @channel.archived?

        render json: { error: "This channel is archived, so its bookmarks can't be changed" }, status: :forbidden
      end
    end
  end
end
