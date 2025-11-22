module Api
  module V1
    class UsersController < BaseController
      before_action :require_login, only: [ :current, :update, :upload_photo ]

      def current
        render json: { user: user_json(current_user) }
      end

      def update
        if current_user.update(user_params)
          render json: { success: true, user: user_json(current_user) }
        else
          render json: { errors: current_user.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def upload_photo
        if params[:photo].present?
          current_user.photo.attach(params[:photo])
          if current_user.photo.attached?
            url = PresignedUrlService.generate_for_user_photo(user: current_user)&.dig(:url)
            render json: { success: true, photo_url: url }
          else
            render json: { errors: [ "Failed to upload photo" ] }, status: :unprocessable_entity
          end
        else
          render json: { errors: [ "No photo provided" ] }, status: :unprocessable_entity
        end
      end

      private

      def user_params
        params.require(:user).permit(:name, :email, :description, :password, :password_confirmation)
      end

      def user_json(user)
        {
          id: user.id,
          name: user.name,
          email: user.email,
          description: user.description,
          photo_url: user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil,
          created_at: user.created_at.iso8601,
          updated_at: user.updated_at.iso8601
        }
      end
    end
  end
end
