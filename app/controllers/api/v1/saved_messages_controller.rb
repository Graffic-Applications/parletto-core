module Api
  module V1
    # Messages the current user saved for later, private to them.
    # A message can be saved by a member of its channel in the current
    # organization; everyone else gets a 404, as for pins. Saving and unsaving
    # are idempotent. The list only shows messages in channels the user is
    # still a member of.
    class SavedMessagesController < BaseController
      include ChannelSummaries

      LIST_LIMIT = 100

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_message, only: [ :create, :destroy ]

      # Newest save first, up to LIST_LIMIT, with the ids of every saved
      # message so menus and the sidebar count know what is saved
      def index
        saved = visible_saved_messages
        entries = saved.newest_first.limit(LIST_LIMIT)
          .includes(message: [ :user, :channel ]).to_a
        preload_summary_members(entries.map { |entry| entry.message.channel })

        render json: {
          success: true,
          saved_messages: entries.map { |entry| entry.as_client_json(channel: channel_summary(entry.message.channel)) },
          message_ids: saved.pluck(:message_id)
        }
      end

      # POST /messages/:message_id/save
      def create
        saved = current_user.saved_messages.find_or_create_by!(message: @message)
        render json: { success: true, saved_message: saved.as_client_json(channel: channel_summary(@message.channel)) }
      rescue ActiveRecord::RecordNotUnique
        # The same save from another tab at the same moment
        saved = current_user.saved_messages.find_by!(message: @message)
        render json: { success: true, saved_message: saved.as_client_json(channel: channel_summary(@message.channel)) }
      end

      # DELETE /messages/:message_id/save
      def destroy
        current_user.saved_messages.where(message: @message).destroy_all
        render json: { success: true }
      end

      private

      def member_channels
        current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
      end

      def visible_saved_messages
        current_user.saved_messages
          .joins(:message).merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
      end

      def set_message
        # A join line can't be saved, forwarded or remembered
        @message = Message.not_deleted.written
          .where(channel_id: member_channels.select(:id))
          .find(params[:message_id])
      end
    end
  end
end
