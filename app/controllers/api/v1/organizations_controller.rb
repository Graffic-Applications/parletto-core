module Api
  module V1
    class OrganizationsController < BaseController
      include InvitationDelivery

      before_action :require_login
      # The list of organizations and moving to another one
      skip_before_action :require_two_factor_setup, only: [ :index, :create, :switch ]
      before_action :require_organization_creation_allowed, only: [ :create ]
      before_action :set_organization, only: [ :show, :switch, :upload_icon, :members, :invite_member, :rescind_invitation, :resend_invitation, :remove_member, :update_member_role, :leave, :mark_all_read ]

      def index
        organizations = current_user.organizations.order(:name)
        render json: {
          organizations: organizations.map { |o| organization_json(o) },
          current_organization_id: session[:current_organization_id]
        }
      end

      def show
        render json: { organization: organization_json(@organization) }
      end

      def create
        organization = current_user.organizations.build(organization_params)

        if organization.save
          # Make user owner
          OrganizationMembership.create!(
            organization: organization,
            user: current_user,
            role: :owner
          )
          WelcomeMessages.post_organization_created(user: current_user, organization: organization)

          # Set as current organization
          remember_current_organization(organization)

          render json: { success: true, organization: organization_json(organization) }
        else
          render json: { errors: organization.errors.full_messages }, status: :unprocessable_entity
        end
      end

      # last_channel_id is the channel or DM the user last opened here, which
      # the organization switcher opens (PCORE-619); null when there is none
      # or it can't be opened any more
      def switch
        remember_current_organization(@organization)
        last_channel = current_user.organization_membership_for(@organization)&.remembered_channel
        render json: { success: true, organization: organization_json(@organization), last_channel_id: last_channel&.id }
      end

      def upload_icon
        unless current_user.owner_of?(@organization)
          return render json: { error: "Only organization owners can change the icon" }, status: :forbidden
        end

        unless params[:icon].present?
          return render json: { errors: [ "No icon provided" ] }, status: :unprocessable_entity
        end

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

        render json: { success: true, icon_url: result[:url] }
      rescue ActiveStorageUploadService::ValidationError => e
        render json: { errors: [ e.message ] }, status: :unprocessable_entity
      rescue ActiveStorageUploadService::UploadError => e
        Rails.logger.error "Failed to upload icon: #{e.message}"
        Rails.logger.error e.backtrace.join("\n")
        render json: { errors: [ e.message ] }, status: :unprocessable_entity
      end

      def members
        # Check membership directly - reload to avoid caching issues
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        # Check if user is an owner
        unless membership.role == "owner"
          return render json: { error: "Only organization owners can view members" }, status: :forbidden
        end

        # The columns member_json reads: whole users rows cost PostgreSQL
        # more than the rest of the page at 1000 people (PCORE-473)
        members = @organization.users.select(:id, :name, :email, :title, :otp_enabled_at).includes(photo_attachment: :blob)
        # This organization's memberships only, in one query: preloading
        # each user's cost more than the users at 1000 people (PCORE-473)
        memberships = @organization.organization_memberships.index_by(&:user_id)
        pending_invitations = @organization.pending_invitations.includes(:invited_by)
        share_links = share_invitation_links?
        expired_invitations = @organization.expired_invitations.includes(:invited_by)
        include_two_factor = current_user.owner_of?(@organization)

        render json: {
          members: members.map { |m| member_json(m, memberships[m.id], include_two_factor: include_two_factor) },
          pending_invitations: pending_invitations.map { |i| invitation_json(i, include_signup_url: share_links) },
          expired_invitations: expired_invitations.map { |i| invitation_json(i) },
          # For the invite form's guest channel picker
          guest_channel_choices: OrganizationInvitation.guest_channel_choices(@organization, current_user).order(:name)
            .map { |c| { id: c.id, name: c.name, private: c.private_channel? } }
        }
      end

      def invite_member
        # Check membership and ownership
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        unless membership.role == "owner"
          return render json: { error: "Only organization owners can invite members" }, status: :forbidden
        end

        invitation = @organization.organization_invitations.build(invitation_params)
        invitation.invited_by = current_user
        check_membership_policy_for_invitation!(@organization, invitation.email)

        if invitation.save
          record_invitation_event(invitation)
          email_sent = deliver_invitation(invitation)
          render json: {
            success: true,
            email_sent: email_sent,
            message: email_sent ? "Invitation sent to #{invitation.email}!" : invitation_not_emailed_message(invitation),
            invitation: invitation_json(invitation, include_signup_url: share_invitation_links?)
          }
        else
          render json: {
            errors: invitation.errors.full_messages
          }, status: :unprocessable_entity
        end
      end

      def rescind_invitation
        # Check membership and ownership
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        unless membership.role == "owner"
          return render json: { error: "Only organization owners can rescind invitations" }, status: :forbidden
        end

        invitation = @organization.organization_invitations.find(params[:invitation_id])
        email = invitation.email

        if invitation.accepted?
          return render json: {
            errors: [ "Cannot rescind an invitation that has already been accepted." ]
          }, status: :unprocessable_entity
        end

        if rescind_invitation_with_event(invitation, actor: current_user)
          render json: {
            success: true,
            message: "Invitation to #{email} has been rescinded."
          }
        else
          render json: {
            errors: [ "Failed to rescind invitation." ]
          }, status: :unprocessable_entity
        end
      end

      def resend_invitation
        # Check membership and ownership
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        unless membership.role == "owner"
          return render json: { error: "Only organization owners can resend invitations" }, status: :forbidden
        end

        invitation = @organization.organization_invitations.find(params[:invitation_id])
        check_membership_policy_for_invitation!(@organization, invitation.email) unless invitation.accepted?

        if invitation.resend!
          email_sent = deliver_invitation(invitation)
          render json: {
            success: true,
            email_sent: email_sent,
            message: email_sent ? "Invitation resent to #{invitation.email}!" : invitation_not_emailed_message(invitation)
          }
        else
          render json: {
            errors: [ "Failed to resend invitation." ]
          }, status: :unprocessable_entity
        end
      end

      def remove_member
        # Check membership and ownership
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        unless membership.role == "owner"
          return render json: { error: "Only organization owners can remove members" }, status: :forbidden
        end

        user = User.find(params[:user_id])
        user_membership = user.organization_membership_for(@organization)

        unless user_membership
          return render json: {
            errors: [ "Member not found in this organization." ]
          }, status: :not_found
        end

        if user_membership.destroy
          AuditEvent.record!(organization: @organization, actor: current_user, action: "member_removed", target: user)
          render json: {
            success: true,
            message: "#{user.name} has been removed from the organization."
          }
        else
          render json: {
            errors: [ "Failed to remove member." ]
          }, status: :unprocessable_entity
        end
      end

      # The current user leaves: their organization membership and every
      # channel membership they hold in it, DMs included, go together
      def leave
        membership = current_user.organization_membership_for(@organization)

        if membership.owner? && @organization.owners.count <= 1
          return render json: {
            errors: [ "You are the last owner. Make someone else an owner or delete the organization first." ]
          }, status: :unprocessable_entity
        end

        ActiveRecord::Base.transaction do
          current_user.channel_memberships.where(channel: @organization.channels).destroy_all
          membership.destroy!
          AuditEvent.record!(organization: @organization, actor: current_user, action: "member_left", target: current_user)
        end

        if session[:current_organization_id] == @organization.id
          session.delete(:current_organization_id)
        end

        render json: {
          success: true,
          message: "You've left #{@organization.name}."
        }
      end

      # Clears every unread badge the current user has in the organization:
      # channels and DMs, and the threads in them
      def mark_all_read
        now = Time.current
        channels = @organization.channels
        current_user.channel_memberships.where(channel: channels)
          .update_all(unread_count: 0, last_read_at: now, updated_at: now)
        ThreadParticipation.where(user: current_user)
          .where(root_message_id: Message.where(channel: channels).select(:id))
          .update_all(unread_count: 0, last_read_at: now, updated_at: now)

        # The same payload as marking one channel read, so every tab's badges follow
        NotificationBroadcaster.deliver(user: current_user, payload: current_user.unread_counts_payload)
        NotificationDismissal.organization_read(current_user, @organization)

        head :no_content
      end

      def update_member_role
        # Check membership and ownership
        membership = current_user.organization_memberships.find_by(organization: @organization)

        unless membership
          return render json: { error: "Not a member of this organization" }, status: :forbidden
        end

        unless membership.role == "owner"
          return render json: { error: "Only organization owners can update member roles" }, status: :forbidden
        end

        user = User.find(params[:user_id])
        user_membership = user.organization_membership_for(@organization)
        new_role = params[:role]

        # Validate role parameter
        unless OrganizationMembership::ROLES.include?(new_role)
          return render json: {
            errors: [ "Invalid role specified." ]
          }, status: :unprocessable_entity
        end

        # Ensure membership exists and belongs to this organization
        unless user_membership
          return render json: {
            errors: [ "Member not found in this organization." ]
          }, status: :not_found
        end

        # Prevent downgrading the last owner
        if user_membership.owner? && new_role != "owner" && @organization.owners.count <= 1
          return render json: {
            errors: [ "Cannot remove the last owner from the organization." ]
          }, status: :unprocessable_entity
        end

        old_role = user_membership.role
        if user_membership.update(role: new_role)
          if old_role != new_role
            AuditEvent.record!(organization: @organization, actor: current_user, action: "member_role_changed",
              target: user, metadata: { from: old_role, to: new_role })
          end
          role_display = { "owner" => "admin", "member" => "member", "guest" => "guest" }.fetch(new_role)
          render json: {
            success: true,
            message: "#{user.name} is now #{role_display.start_with?("a") ? "an" : "a"} #{role_display}."
          }
        else
          render json: {
            errors: user_membership.errors.full_messages
          }, status: :unprocessable_entity
        end
      end

      private

      # Organizations the user doesn't belong to are a 404, so ids aren't confirmed
      # A bot's user is in no organization, so a bot finds only
      # its own, and any other id is a 404
      def set_organization
        organizations = current_bot ? Organization.where(id: current_bot.organization_id) : current_user.organizations
        @organization = organizations.find(params[:id])
      end

      def organization_params
        params.require(:organization).permit(:name)
      end

      def invitation_params
        # The role is validated against OrganizationInvitation::ROLES
        params.require(:organization_invitation).permit(:email, channel_ids: [])
          .merge(role: params.dig(:organization_invitation, :role).to_s)
      end

      def organization_json(organization)
        membership = current_user.organization_membership_for(organization)
        server_admin = ServerAdmin.allowed?(current_user, organization)
        {
          id: organization.id,
          name: organization.name,
          description: organization.description,
          icon_url: organization.icon.attached? ? PresignedUrlService.generate_for_organization_icon(organization: organization)&.dig(:url) : nil,
          user_role: membership&.role,
          # Members reopen it from the org menu
          has_welcome_message: organization.welcome_message.present?,
          # Owners turn it on in Settings → Details
          require_two_factor: organization.require_two_factor,
          # "Bo joined #General" lines, on unless owners turn them off there
          join_messages_enabled: organization.join_messages_enabled,
          # Link previews under messages, on unless owners turn them off there
          link_previews_enabled: organization.link_previews_enabled,
          # Settings → Server health, see ServerAdmin
          server_admin: server_admin,
          # A newer release to upgrade to, server admins only (UpdateNotice)
          update_available: server_admin ? UpdateNotice.available : nil,
          # A host's extra settings links, only those for this role
          settings_links: settings_links_json(organization, membership&.role),
          created_at: organization.created_at.iso8601,
          updated_at: organization.updated_at.iso8601
        }
      end

      # Rails.configuration.x.organization_settings_links, checked at boot in
      # config/application.rb. A link without roles is for every member.
      def settings_links_json(organization, role)
        return [] unless role

        links = Rails.configuration.x.organization_settings_links.presence || []
        links.filter_map do |link|
          link = link.to_h.symbolize_keys
          roles = link[:roles]
          next if roles.present? && Array(roles).map(&:to_s).exclude?(role.to_s)

          {
            label: link[:label],
            path: link[:path].gsub(/:id\b/, organization.id.to_s),
            icon: link[:icon]&.to_s,
            web_only: link[:web_only] == true
          }
        end
      end

      # +membership+ is the user's in the organization, looked up for all
      # members at once; organization_membership_for would query once each
      def member_json(user, membership, include_two_factor: false)
        photo_url = if user.photo.attached?
          PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url)
        end

        json = {
          id: user.id,
          name: user.name,
          email: user.email,
          # Shown under the name in the members list
          title: user.title,
          photo_url: photo_url,
          role: membership&.role || "member",
          joined_at: membership&.created_at&.iso8601
        }
        # For owners, before and after requiring it. Reads
        # otp_enabled_at, a users column, so no extra query per member.
        json[:two_factor_enabled] = user.two_factor_enabled? if include_two_factor
        json
      end

      # The invitation link carries the invitation token, so it is only sent to
      # owners, who are the ones who manage invitations. They get it even with
      # SMTP configured, so they can share it by hand when an email bounces or
      # could not be sent.
      def share_invitation_links?
        current_user.owner_of?(@organization)
      end

      def invitation_json(invitation, include_signup_url: false)
        json = {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          channel_names: invitation.guest_channels.order(:name).pluck(:name),
          invited_by_name: invitation.invited_by.name,
          created_at: invitation.created_at.iso8601,
          expires_at: invitation.expires_at.iso8601,
          # null for invitations made before this was recorded
          emailed: invitation.emailed
        }
        # Named signup_url for API clients, but it is the invitation page, which
        # accepts for a signed-in invitee and sends others to log in or sign up.
        json[:signup_url] = invitation_url(invitation.token) if include_signup_url
        json
      end
    end
  end
end
