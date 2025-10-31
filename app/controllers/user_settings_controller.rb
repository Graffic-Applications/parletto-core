class UserSettingsController < ApplicationController
  before_action :require_login

  def index
    redirect_to user_settings_photo_path
  end

  def photo
    # Generate presigned GET URL for existing photo if available
    @photo_url = if current_user.photo.attached?
      PresignedUrlService.generate_for_user_photo(user: current_user)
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
end

