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
      # Purge existing icon if present
      @organization.icon.purge if @organization.icon.attached?

      # Attach the new icon using Active Storage
      @organization.icon.attach(params[:icon])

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
