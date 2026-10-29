module Api
  module V1
    # The bookmarks bar under a channel's header (PCORE-246). Scoped like pins:
    # anyone who can see the channel can list them, only its members can add,
    # edit or remove bookmarks; everyone else gets a 404. An archived
    # channel's bookmarks can be read but not changed.
    class ChannelBookmarksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      # Listed in a public channel's preview too (PCORE-258)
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

      def update
        @bookmark.update!(bookmark_params)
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
