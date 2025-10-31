class OrganizationSettingsController < ApplicationController
  before_action :require_login
  before_action :set_organization
  before_action :require_organization_membership
  before_action :require_owner_access, only: [ :server_settings, :update_server_settings, :members, :invite_member, :remove_member, :update_member_role, :upload_icon ]

  def index
    redirect_to organization_organization_settings_server_path(@organization)
  end

  def server_settings
    # Load organization settings data
    # Generate presigned GET URL for existing icon if available
    @icon_url = if @organization.icon.attached?
      PresignedUrlService.generate_for_organization_icon(organization: @organization)
    end
  end

  def upload_icon
    unless params[:icon].present?
      render json: { error: "No file provided" }, status: :unprocessable_entity
      return
    end

    # Validate file size (5MB limit)
    if params[:icon].size > 5.megabytes
      render json: { error: "File size must be less than 5MB" }, status: :unprocessable_entity
      return
    end

    # Validate content type
    unless params[:icon].content_type&.start_with?("image/")
      render json: { error: "File must be an image" }, status: :unprocessable_entity
      return
    end

    begin
      # Debug: Log existing icon info before purge
      if @organization.icon.attached?
        old_blob = @organization.icon.blob
        Rails.logger.info "DEBUG: Existing icon blob key: #{old_blob.key}"
        Rails.logger.info "DEBUG: Existing icon blob id: #{old_blob.id}"
      end

      # Purge existing icon if present
      if @organization.icon.attached?
        old_blob_key = @organization.icon.blob.key
        old_blob_id = @organization.icon.blob.id
        Rails.logger.info "DEBUG: Purging existing icon with key: #{old_blob_key}, id: #{old_blob_id}"

        begin
          @organization.icon.purge
          Rails.logger.info "DEBUG: Purge complete"
        rescue => purge_error
          Rails.logger.warn "DEBUG: Purge raised error: #{purge_error.class} - #{purge_error.message}"
          Rails.logger.warn "DEBUG: Purge backtrace: #{purge_error.backtrace.first(5).join("\n")}"

          # If purge fails, manually clean up the attachment
          # The attachment might be gone but the blob/file might still exist
          begin
            attachment = ActiveStorage::Attachment.find_by(
              record_type: "Organization",
              record_id: @organization.id,
              name: "icon"
            )
            if attachment
              Rails.logger.info "DEBUG: Manually deleting attachment record"
              attachment.destroy
            end
          rescue => attachment_error
            Rails.logger.warn "DEBUG: Failed to delete attachment: #{attachment_error.message}"
          end

          # Manually delete the blob record if it still exists
          begin
            old_blob = ActiveStorage::Blob.find_by(id: old_blob_id)
            if old_blob
              Rails.logger.info "DEBUG: Manually deleting blob record"
              old_blob.destroy
            end
          rescue => blob_destroy_error
            Rails.logger.warn "DEBUG: Failed to destroy blob record: #{blob_destroy_error.message}"
          end
        end

        # Ensure purge operations complete before continuing
        Rails.logger.info "DEBUG: Continuing with new upload..."
      end

      # Create blob with custom key: {organization_id}/icons/{unique_token}
      # This ensures files are stored at dev-organizations/{organization_id}/icons
      Rails.logger.info "DEBUG: Starting new blob creation..."
      file = params[:icon]
      custom_key = "#{@organization.id}/icons/#{SecureRandom.alphanumeric(28)}"

      Rails.logger.info "DEBUG: Custom key we're creating: #{custom_key}"

      # Calculate checksum and metadata using Active Storage's helpers
      Rails.logger.info "DEBUG: Starting file processing..."
      file.rewind if file.respond_to?(:rewind)
      checksum = Digest::MD5.base64digest(file.read)
      file.rewind if file.respond_to?(:rewind)
      byte_size = file.size
      filename = file.original_filename
      content_type = file.content_type

      Rails.logger.info "DEBUG: File metadata - size: #{byte_size}, content_type: #{content_type}, filename: #{filename}"
      Rails.logger.info "DEBUG: Checksum calculated: #{checksum}"

      # Create blob with our custom key - upload FIRST, then create the record
      # This avoids any issues with Active Storage trying to verify keys

      # Create blob record first with our custom key
      Rails.logger.info "DEBUG: Creating blob record with custom key: #{custom_key}"
      blob = ActiveStorage::Blob.new(
        filename: filename,
        content_type: content_type,
        byte_size: byte_size,
        checksum: checksum,
        service_name: Rails.application.config.active_storage.service.to_s
      )

      # Save the blob (this will auto-generate a key)
      blob.save!
      Rails.logger.info "DEBUG: Blob saved with auto-generated key: #{blob.key}"

      # Update the key to our custom value (bypasses callbacks)
      blob.update_column(:key, custom_key)

      # Reload to get fresh blob with correct key
      blob.reload

      Rails.logger.info "DEBUG: Blob reloaded. Key: #{blob.key}, ID: #{blob.id}"
      Rails.logger.info "DEBUG: Blob service: #{blob.service.class}"
      Rails.logger.info "DEBUG: About to upload file. File position: #{file.pos rescue 'unknown'}"

      # Now upload the file using blob.upload - this will use blob.key from the reloaded instance
      Rails.logger.info "DEBUG: Uploading file to storage with key: #{blob.key}"
      file.rewind if file.respond_to?(:rewind)

      begin
        blob.upload(file)
        Rails.logger.info "DEBUG: File uploaded successfully to key: #{blob.key}"
      rescue => e
        Rails.logger.error "DEBUG: Upload error - #{e.class}: #{e.message}"
        Rails.logger.error "DEBUG: Error class: #{e.class.name}"
        Rails.logger.error "DEBUG: Full backtrace:\n#{e.backtrace.first(10).join("\n")}"
        raise
      end

      # Attach the blob to the organization
      @organization.icon.attach(blob)

      # Reload to ensure the attachment is saved and get the new blob
      @organization.reload

      # Ensure we have the blob before proceeding
      unless @organization.icon.attached?
        render json: { error: "Failed to attach icon" }, status: :unprocessable_entity
        return
      end

      blob = @organization.icon.blob
      Rails.logger.info "New icon attached with blob key: #{blob.key}, filename: #{blob.filename}"

      # Generate presigned GET URL for the new icon
      # Active Storage uploads are synchronous, but we wait briefly to ensure R2 has the file
      # Even if the file isn't ready, the presigned URL will work once it is
      icon_url = PresignedUrlService.generate_for_organization_icon(organization: @organization, wait_for_upload: true)

      # URL generation should always succeed (it doesn't require the file to exist)
      unless icon_url
        Rails.logger.error "Failed to generate presigned URL for blob key: #{blob.key}"
        render json: { error: "Failed to generate access URL" }, status: :unprocessable_entity
        return
      end

      render json: {
        success: true,
        icon_url: icon_url&.dig(:url)
      }, status: :ok
    rescue StandardError => e
      Rails.logger.error "Failed to upload icon: #{e.message}"
      Rails.logger.error e.backtrace.join("\n")
      render json: { error: "Failed to upload icon: #{e.message}" }, status: :unprocessable_entity
    end
  end

  def update_server_settings
    if @organization.update(organization_params)
      flash[:notice] = "Organization settings updated successfully!"
      redirect_to organization_organization_settings_server_path(@organization)
    else
      flash[:alert] = "Failed to update organization settings."
      render :server_settings
    end
  end

  def members
    @members = @organization.users.includes(:organization_memberships)
    @pending_invitations = @organization.pending_invitations.includes(:invited_by)
  end

  def invite_member
    invitation = @organization.organization_invitations.build(invitation_params)
    invitation.invited_by = current_user

    if invitation.save
      OrganizationInvitationMailer.invitation_email(invitation).deliver_now
      flash[:notice] = "Invitation sent to #{invitation.email}!"
    else
      flash[:alert] = "Failed to send invitation: #{invitation.errors.full_messages.join(', ')}"
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def remove_member
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)

    if membership && membership.destroy
      flash[:notice] = "#{user.name} has been removed from the organization."
    else
      flash[:alert] = "Failed to remove member."
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def update_member_role
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)

    if membership && membership.update(role: params[:role])
      flash[:notice] = "#{user.name}'s role has been updated to #{params[:role]}."
    else
      flash[:alert] = "Failed to update member role."
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  private

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def require_owner_access
    unless current_user.owner_of?(@organization)
      flash[:alert] = "You don't have permission to access this page."
      redirect_to channels_path
    end
  end

  def organization_params
    params.require(:organization).permit(:name, :description)
  end

  def invitation_params
    params.require(:organization_invitation).permit(:email)
  end
end
