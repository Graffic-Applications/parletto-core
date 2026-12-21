class OrganizationSettingsController < ApplicationController
  include InvitationDelivery

  before_action :require_login
  before_action :set_organization
  before_action :require_organization_membership
  before_action :require_owner_access, only: [ :server_settings, :update_server_settings, :members, :groups, :integrations, :emoji, :default_channels, :audit_log, :reports, :analytics, :invite_member, :remove_member, :update_member_role, :upload_icon, :resend_invitation, :rescind_invitation, :destroy, :export ]

  rate_limit to: 3, within: 10.minutes, only: :export, with: -> { export_rate_limited }

  OWNER_TWO_FACTOR_FIRST = "Turn on two-factor sign-in for your own account first".freeze

  def index
    # Render React layout so React Router can handle routing logic
    # (including mobile-specific redirects)
    render html: "", layout: "react"
  end

  def server_settings
    # Extra safeguard to ensure only owners can access this page,
    # even if before_actions are skipped for some reason.
    unless OrganizationMembership.exists?(organization: @organization, user: current_user, role: "owner")
      respond_to do |format|
        format.html do
          flash[:alert] = "You don't have permission to access this page."
          redirect_to channels_path
        end
        format.json { render json: { success: false, errors: [ "You don't have permission to access this page." ] }, status: :forbidden }
      end
      return
    end

    # Load organization settings data
    # Generate CDN URL for existing icon if available
    @icon_url = if @organization.icon.attached?
      PresignedUrlService.generate_for_organization_icon(organization: @organization)
    end
    render html: "", layout: "react"
  end

  def upload_icon
    service = ActiveStorageUploadService.new(
      record: @organization,
      attachment_name: :icon,
      file: params[:icon],
      max_size: 5.megabytes,
      allowed_content_types: [ "image/*" ],
      key_prefix: "organizations/#{@organization.id}",
      key_folder: "icons",
      generate_url: true,
      url_service: PresignedUrlService,
      wait_for_upload: true
    )

    result = service.upload
    # Never the file name or URL; there is no way to remove an icon yet
    AuditEvent.record!(organization: @organization, actor: current_user, action: "organization_icon_changed", metadata: { removed: false })
    # Every member's switcher shows the new icon
    @organization.broadcast_organizations_changed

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
    attributes = organization_params
    # Nobody locks the organization without a key of their own
    if ActiveModel::Type::Boolean.new.cast(attributes[:require_two_factor]) && !current_user.two_factor_enabled?
      respond_to do |format|
        format.html do
          flash[:alert] = OWNER_TWO_FACTOR_FIRST
          redirect_to organization_organization_settings_details_path(@organization)
        end
        format.json { render json: { success: false, errors: [ OWNER_TWO_FACTOR_FIRST ] }, status: :unprocessable_entity }
      end
      return
    end

    updated = Organization.transaction do
      raise ActiveRecord::Rollback unless @organization.update(attributes)

      if @organization.saved_change_to_require_two_factor?
        AuditEvent.record!(organization: @organization, actor: current_user,
          action: @organization.require_two_factor? ? "two_factor_required" : "two_factor_requirement_removed")
      end
      # Only an actual change of name
      if @organization.saved_change_to_name?
        from, to = @organization.saved_change_to_name
        AuditEvent.record!(organization: @organization, actor: current_user, action: "organization_renamed",
          metadata: { from: from, to: to })
      end
      true
    end

    if updated
      respond_to do |format|
        format.html do
          flash[:notice] = "Organization settings updated successfully!"
          redirect_to organization_organization_settings_details_path(@organization)
        end
        format.json { render json: { success: true, organization: @organization, message: "Organization settings updated successfully!" } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to update organization settings."
          render :server_settings, layout: "react"
        end
        format.json { render json: { success: false, errors: @organization.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  def members
    @members = @organization.users.includes(:organization_memberships, photo_attachment: :blob)
    @pending_invitations = @organization.pending_invitations.includes(:invited_by)
    @expired_invitations = @organization.expired_invitations.includes(:invited_by)
    render html: "", layout: "react"
  end

  def groups
    render html: "", layout: "react"
  end

  def integrations
    render html: "", layout: "react"
  end

  def emoji
    render html: "", layout: "react"
  end

  def reports
    render html: "", layout: "react"
  end

  def audit_log
    render html: "", layout: "react"
  end

  def analytics
    render html: "", layout: "react"
  end

  # Server health: a 404 for anyone but a server admin, so the page isn't
  # known to exist on a host with several organizations
  def health
    unless ServerAdmin.allowed?(current_user, @organization)
      return render file: Rails.public_path.join("404.html"), layout: false, status: :not_found
    end

    render html: "", layout: "react"
  end

  def default_channels
    render html: "", layout: "react"
  end

  def invite_member
    invitation = @organization.organization_invitations.build(invitation_params)
    invitation.invited_by = current_user
    check_membership_policy_for_invitation!(@organization, invitation.email)

    if invitation.save
      record_invitation_event(invitation)
      email_sent = deliver_invitation(invitation)
      message = email_sent ? "Invitation sent to #{invitation.email}!" : invitation_not_emailed_message(invitation)
      respond_to do |format|
        format.html do
          flash[:notice] = message
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: true, email_sent: email_sent, invitation: invitation, message: message } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to send invitation: #{invitation.errors.full_messages.join(', ')}"
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: invitation.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  def remove_member
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)

    if membership && membership.destroy
      AuditEvent.record!(organization: @organization, actor: current_user, action: "member_removed", target: user)
      respond_to do |format|
        format.html do
          flash[:notice] = "#{user.name} has been removed from the organization."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: true, message: "#{user.name} has been removed from the organization." } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to remove member."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Failed to remove member." ] }, status: :unprocessable_entity }
      end
    end
  end

  def update_member_role
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)
    new_role = params[:role]

    # Validate role parameter
    unless OrganizationMembership::ROLES.include?(new_role)
      respond_to do |format|
        format.html do
          flash[:alert] = "Invalid role specified."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Invalid role specified." ] }, status: :unprocessable_entity }
      end
      return
    end

    # Ensure membership exists and belongs to this organization
    unless membership
      respond_to do |format|
        format.html do
          flash[:alert] = "Member not found in this organization."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Member not found in this organization." ] }, status: :not_found }
      end
      return
    end

    # Prevent downgrading the last owner
    if membership.owner? && new_role != "owner" && @organization.owners.count <= 1
      respond_to do |format|
        format.html do
          flash[:alert] = "Cannot remove the last owner from the organization."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Cannot remove the last owner from the organization." ] }, status: :unprocessable_entity }
      end
      return
    end

    old_role = membership.role
    if membership.update(role: new_role)
      if old_role != new_role
        AuditEvent.record!(organization: @organization, actor: current_user, action: "member_role_changed",
          target: user, metadata: { from: old_role, to: new_role })
      end
      role_display = { "owner" => "admin", "member" => "member", "guest" => "guest" }.fetch(new_role)
      respond_to do |format|
        format.html do
          flash[:notice] = "#{user.name} is now #{role_display.start_with?("a") ? "an" : "a"} #{role_display}."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: true, membership: membership, message: "#{user.name} is now #{role_display.start_with?("a") ? "an" : "a"} #{role_display}." } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to update member role: #{membership.errors.full_messages.join(', ')}"
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: membership.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  def resend_invitation
    invitation = @organization.organization_invitations.find(params[:invitation_id])
    check_membership_policy_for_invitation!(@organization, invitation.email) unless invitation.accepted?

    if invitation.resend!
      email_sent = deliver_invitation(invitation)
      message = email_sent ? "Invitation resent to #{invitation.email}!" : invitation_not_emailed_message(invitation)
      respond_to do |format|
        format.html do
          flash[:notice] = message
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: true, email_sent: email_sent, invitation: invitation, message: message } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to resend invitation."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Failed to resend invitation." ] }, status: :unprocessable_entity }
      end
    end
  end

  def rescind_invitation
    invitation = @organization.organization_invitations.find(params[:invitation_id])
    email = invitation.email

    if invitation.accepted?
      respond_to do |format|
        format.html do
          flash[:alert] = "Cannot rescind an invitation that has already been accepted."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Cannot rescind an invitation that has already been accepted." ] }, status: :unprocessable_entity }
      end
    elsif rescind_invitation_with_event(invitation, actor: current_user)
      respond_to do |format|
        format.html do
          flash[:notice] = "Invitation to #{email} has been rescinded."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: true, message: "Invitation to #{email} has been rescinded." } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to rescind invitation."
          redirect_to organization_organization_settings_members_path(@organization)
        end
        format.json { render json: { success: false, errors: [ "Failed to rescind invitation." ] }, status: :unprocessable_entity }
      end
    end
  end

  def destroy
    organization_name = @organization.name

    if @organization.destroy
      # Clear session if this was the current organization
      if session[:current_organization_id] == @organization.id
        session.delete(:current_organization_id)
      end

      respond_to do |format|
        format.html do
          flash[:notice] = "Organization '#{organization_name}' has been deleted."
          redirect_to channels_path
        end
        format.json { render json: { success: true, message: "Organization '#{organization_name}' has been deleted." } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:alert] = "Failed to delete organization: #{@organization.errors.full_messages.join(', ')}"
          redirect_to organization_organization_settings_details_path(@organization)
        end
        format.json { render json: { success: false, errors: @organization.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  # JSON archive of what the owner can read (see OrganizationExport)
  def export
    export = OrganizationExport.new(organization: @organization, user: current_user, base_url: request.base_url)
    json = export.to_json
    # Recorded once the archive is built, so it is not in this export itself
    AuditEvent.record!(organization: @organization, actor: current_user, action: "organization_exported",
      metadata: { format: "json" })
    send_data json, type: :json, disposition: "attachment", filename: export.filename
  end

  private

  def export_rate_limited
    respond_to do |format|
      format.html do
        flash[:alert] = "Too many exports. Try again in a few minutes."
        redirect_to organization_organization_settings_details_path(@organization)
      end
      format.json { render json: { success: false, errors: [ "Too many exports. Try again in a few minutes." ] }, status: :too_many_requests }
    end
  end

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def require_owner_access
    unless OrganizationMembership.exists?(organization: @organization, user: current_user, role: "owner")
      respond_to do |format|
        format.html do
          flash[:alert] = "You don't have permission to access this page."
          redirect_to channels_path
        end
        format.json { render json: { success: false, errors: [ "You don't have permission to access this page." ] }, status: :forbidden }
      end
      nil
    end
  end

  def organization_params
    params.require(:organization).permit(:name, :description, :require_two_factor, :join_messages_enabled, :link_previews_enabled)
  end

  def invitation_params
    # The role is validated against OrganizationInvitation::ROLES
    params.require(:organization_invitation).permit(:email, channel_ids: [])
      .merge(role: params.dig(:organization_invitation, :role).to_s)
  end
end
