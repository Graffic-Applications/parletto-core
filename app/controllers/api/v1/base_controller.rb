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
        render json: { error: 'Content-Type must be application/json' }, status: :not_acceptable
      end
      
      def not_found
        render json: { error: 'Resource not found' }, status: :not_found
      end
      
      def unprocessable_entity(exception)
        render json: { errors: exception.record.errors.full_messages }, status: :unprocessable_entity
      end
    end
  end
end

