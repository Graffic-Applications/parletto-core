class OrganizationSettingsController < ApplicationController
  before_action :require_login
  before_action :set_organization
  before_action :require_organization_membership
  before_action :require_owner_access, only: [ :server_settings, :update_server_settings, :members, :invite_member, :remove_member, :update_member_role, :upload_icon, :resend_invitation, :rescind_invitation ]

  def index
    redirect_to organization_organization_settings_details_path(@organization)
  end

  def server_settings
    # Load organization settings data
    # Generate presigned GET URL for existing icon if available
    @icon_url = if @organization.icon.attached?
      PresignedUrlService.generate_for_organization_icon(organization: @organization)
    end
  end

  def upload_icon
    service = ActiveStorageUploadService.new(
      record: @organization,
      attachment_name: :icon,
      file: params[:icon],
      max_size: 5.megabytes,
      allowed_content_types: [ "image/*" ],
      key_prefix: @organization.id.to_s,
      key_folder: "icons",
      generate_url: true,
      url_service: PresignedUrlService,
      wait_for_upload: true
    )

    result = service.upload

    render json: {
      success: true,
      icon_url: result[:url]
    }, status: :ok
  rescue ActiveStorageUploadService::ValidationError => e
    render_error(errors: e.message, status: :unprocessable_entity)
  rescue ActiveStorageUploadService::UploadError => e
    Rails.logger.error "Failed to upload icon: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: e.message, status: :unprocessable_entity)
  end

  def update_server_settings
    if @organization.update(organization_params)
      flash[:notice] = "Organization settings updated successfully!"
      redirect_to organization_organization_settings_details_path(@organization)
    else
      flash[:alert] = "Failed to update organization settings."
      render :server_settings
    end
  end

  def members
    @members = @organization.users.includes(:organization_memberships, photo_attachment: :blob)
    @pending_invitations = @organization.pending_invitations.includes(:invited_by)
    @expired_invitations = @organization.expired_invitations.includes(:invited_by)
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
    new_role = params[:role]

    # Validate role parameter
    unless %w[owner member].include?(new_role)
      flash[:alert] = "Invalid role specified."
      redirect_to organization_organization_settings_members_path(@organization)
      return
    end

    # Ensure membership exists and belongs to this organization
    unless membership
      flash[:alert] = "Member not found in this organization."
      redirect_to organization_organization_settings_members_path(@organization)
      return
    end

    # Prevent downgrading the last owner
    if membership.owner? && new_role == "member" && @organization.owners.count <= 1
      flash[:alert] = "Cannot remove the last owner from the organization."
      redirect_to organization_organization_settings_members_path(@organization)
      return
    end

    if membership.update(role: new_role)
      role_display = new_role == "owner" ? "admin" : "member"
      flash[:notice] = "#{user.name} has been upgraded to #{role_display}."
    else
      flash[:alert] = "Failed to update member role: #{membership.errors.full_messages.join(', ')}"
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def resend_invitation
    invitation = @organization.organization_invitations.find(params[:invitation_id])

    if invitation.resend!
      flash[:notice] = "Invitation resent to #{invitation.email}!"
    else
      flash[:alert] = "Failed to resend invitation."
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def rescind_invitation
    invitation = @organization.organization_invitations.find(params[:invitation_id])
    email = invitation.email

    if invitation.accepted?
      flash[:alert] = "Cannot rescind an invitation that has already been accepted."
    elsif invitation.destroy
      flash[:notice] = "Invitation to #{email} has been rescinded."
    else
      flash[:alert] = "Failed to rescind invitation."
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
