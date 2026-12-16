module Api
  module V1
    # Pinned messages in a channel. Scoped like the messages index:
    # anyone who can see the channel can list them, only its members can pin
    # or unpin; everyone else gets a 404. Pinning and unpinning are idempotent.
    class PinsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      # Listed in a public channel's preview too
      before_action :require_channel_visibility, only: [ :index ]
      before_action :require_channel_membership, except: [ :index ]

      # Newest pin first
      def index
        pins = @channel.pins
          .joins(:message).merge(Message.not_deleted)
          .includes(:pinned_by, message: :user)
          .newest_first

        render json: { success: true, pins: pins.map(&:as_client_json) }
      end

      # POST with message_id, which may be a thread reply
      def create
        message = @channel.messages.find(params[:message_id])
        # Nor can a join line be pinned
        return not_found if message.deleted? || message.system?

        pin = Pin.find_or_create_by!(message: message) do |new_pin|
          new_pin.channel = @channel
          new_pin.pinned_by = current_user
        end
        if pin.previously_new_record?
          Pin.broadcast_change(channel: @channel, message_id: message.id, pinned: true)
          ChannelEventMessages.pinned(user: current_user, channel: @channel)
        end

        render json: { success: true, pin: pin.as_client_json }
      rescue ActiveRecord::RecordNotUnique
        # Someone else pinned it at the same moment
        render json: { success: true, pin: message.reload.pin.as_client_json }
      end

      # DELETE /pins/:message_id
      def destroy
        message = @channel.messages.find(params[:message_id])
        return not_found if message.deleted?

        if message.pin&.destroy
          Pin.broadcast_change(channel: @channel, message_id: message.id, pinned: false)
        end

        render json: { success: true }
      end
    end
  end
end
