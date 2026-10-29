module Api
  module V1
    class BaseController < ApplicationController
      # Skip CSRF token verification for API requests
      skip_before_action :verify_authenticity_token

      # Ensure JSON format
      before_action :ensure_json_request

      # Error handling
      rescue_from ActiveRecord::RecordNotFound, with: :not_found
      rescue_from ActiveRecord::RecordInvalid, with: :unprocessable_entity

      private

      def ensure_json_request
        return if request.format.json?
        render json: { error: "Content-Type must be application/json" }, status: :not_acceptable
      end

      def not_found
        render json: { error: "Resource not found" }, status: :not_found
      end

      # For routes nested under a channel (/channels/:channel_id/...). A deleted
      # channel is gone, even for its members, so it 404s like a missing one.
      def set_channel
        @channel = current_organization.channels.not_deleted.find(params[:channel_id])
      end

      # Non-members get the same 404 as a missing channel, so a private
      # channel's or DM's existence isn't revealed. Expects @channel.
      def require_channel_membership
        not_found unless current_user.channel_memberships.exists?(channel: @channel)
      end

      # Public channels are visible to the whole organization except guests
      # (PCORE-252); private channels, DMs and guests need membership. The
      # channel browser lists the same channels, and this gate is what lets a
      # public channel be previewed before joining (PCORE-258).
      def require_channel_visibility
        not_found unless @channel.visible_to?(current_user)
      end

      # Guests (PCORE-252) can't create channels, invite people or the like
      def forbid_guests
        return unless current_user_guest?

        render json: { error: "Guests can't do that" }, status: :forbidden
      end

      def current_user_guest?
        return @current_user_guest if defined?(@current_user_guest)

        @current_user_guest = current_user.guest_of?(current_organization)
      end

      def unprocessable_entity(exception)
        render json: { errors: exception.record.errors.full_messages }, status: :unprocessable_entity
      end
    end
  end
end
