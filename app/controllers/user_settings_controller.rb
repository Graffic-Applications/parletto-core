class UserSettingsController < ApplicationController
  include CurrentPasswordConfirmation

  before_action :require_login
  # Where two-factor sign-in is set up, so an organization requiring it can't block it (PCORE-276)
  skip_before_action :require_two_factor_setup

  def index
    # Generate CDN URL for existing photo if available
    @photo_url = if current_user.photo.attached?
      PresignedUrlService.generate_for_user_photo(user: current_user)
    end
    render html: "", layout: "react"
  end

  def notifications
    # Render notifications settings page
    render html: "", layout: "react"
  end

  def update
    attributes = user_params
    if credential_change?(attributes) && !current_password_confirmed?
      respond_to do |format|
        format.html do
          flash.now[:alert] = CURRENT_PASSWORD_INCORRECT
          render html: "", status: :unprocessable_entity, layout: "react"
        end
        format.json { render json: { success: false, errors: [ CURRENT_PASSWORD_INCORRECT ] }, status: :unprocessable_entity }
      end
      return
    end

    if update_current_user(attributes)
      sign_out_other_sessions if attributes[:password].present?
      respond_to do |format|
        format.html do
          flash[:notice] = "Profile updated successfully."
          redirect_to user_settings_path
        end
        format.json { render json: { success: true, user: user_json(current_user), message: "Profile updated successfully." } }
      end
    else
      # Reload photo URL for the view
      @photo_url = if current_user.photo.attached?
        PresignedUrlService.generate_for_user_photo(user: current_user)
      end
      respond_to do |format|
        format.html do
          flash.now[:alert] = current_user.errors.full_messages.join(", ")
          # Render the React shell with an unprocessable_entity status.
          # The React app will display validation errors from flash.
          render html: "", status: :unprocessable_entity, layout: "react"
        end
        format.json { render json: { success: false, errors: current_user.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  def upload_photo
    service = ActiveStorageUploadService.new(
      record: current_user,
      attachment_name: :photo,
      file: params[:photo],
      max_size: 5.megabytes,
      allowed_content_types: [ "image/*" ],
      key_prefix: "users/#{current_user.id}",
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
    render_error(errors: e.message, status: :unprocessable_entity)
  rescue ActiveStorageUploadService::UploadError => e
    Rails.logger.error "Failed to upload photo: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: e.message, status: :unprocessable_entity)
  end

  private

  # An explicit list, so password_digest never reaches the browser.
  def user_json(user)
    user.as_json(only: %i[id name email description show_link_previews presence_visible created_at updated_at])
  end

  def user_params
    params.require(:user).permit(:name, :email, :description, :show_link_previews, :presence_visible, :password, :password_confirmation)
  end
end
