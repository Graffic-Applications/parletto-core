class UserSettingsController < ApplicationController
  layout "user_settings"
  before_action :require_login

  def index
    # Generate presigned GET URL for existing photo if available
    @photo_url = if current_user.photo.attached?
      PresignedUrlService.generate_for_user_photo(user: current_user)
    end
  end

  def update
    if current_user.update(user_params)
      flash[:notice] = "Profile updated successfully."
      redirect_to user_settings_path
    else
      # Reload photo URL for the view
      @photo_url = if current_user.photo.attached?
        PresignedUrlService.generate_for_user_photo(user: current_user)
      end
      flash.now[:alert] = current_user.errors.full_messages.join(", ")
      render :index, status: :unprocessable_entity
    end
  end

  def upload_photo
    begin
      service = ActiveStorageUploadService.new(
        record: current_user,
        attachment_name: :photo,
        file: params[:photo],
        max_size: 5.megabytes,
        allowed_content_types: [ "image/*" ],
        key_prefix: current_user.id.to_s,
        key_folder: "photos",
        generate_url: true,
        url_service: PresignedUrlService,
        wait_for_upload: true
      )

      result = service.upload

      render json: {
        success: true,
        photo_url: result[:url]
      }, status: :ok
    rescue ActiveStorageUploadService::ValidationError => e
      render json: { error: e.message }, status: :unprocessable_entity
    rescue ActiveStorageUploadService::UploadError => e
      Rails.logger.error "Failed to upload photo: #{e.message}"
      Rails.logger.error e.backtrace.join("\n")
      render json: { error: e.message }, status: :unprocessable_entity
    end
  end

  private

  def user_params
    params.require(:user).permit(:name, :email, :description)
  end
end

