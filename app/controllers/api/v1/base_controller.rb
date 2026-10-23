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

      # Non-members get the same 404 as a missing channel, so a private
      # channel's or DM's existence isn't revealed. Expects @channel.
      def require_channel_membership
        not_found unless current_user.channel_memberships.exists?(channel: @channel)
      end

      # Public channels are visible to the whole organization; private
      # channels and DMs only to their members.
      def require_channel_visibility
        require_channel_membership unless @channel.public_channel?
      end

      def unprocessable_entity(exception)
        render json: { errors: exception.record.errors.full_messages }, status: :unprocessable_entity
      end
    end
  end
end
