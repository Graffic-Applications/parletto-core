module Api
  module V1
    # The notification inbox (UserNotification): the bell in the org rail
    # and /notifications. The current user's own, in every organization, so
    # no current organization is needed: an invitation shows whichever one
    # is open, or with none. People only: a bot token is a 403.
    class NotificationsController < BaseController
      before_action :require_login
      # Joining another organization isn't held back by one requiring
      # two-factor sign-in, as on the onboarding page
      skip_before_action :require_two_factor_setup
      before_action :set_notification, only: [ :accept, :decline ]

      # { notifications: [...], unread_count }
      def index
        notifications = UserNotification.listed(current_user)
          .includes(organization_invitation: [ :invited_by, { organization: :organization_memberships } ])
        render json: {
          notifications: notifications.map(&:as_inbox_json),
          unread_count: notifications.count { |notification| !notification.read? }
        }
      end

      # Opening the inbox reads everything in it; the bell's badge clears
      # in the user's other tabs too. updated_at stays when it arrived, the
      # list's order.
      def read
        updated = UserNotification.listed(current_user).unread.update_all(read_at: Time.current)
        UserNotification.broadcast_changed(current_user) if updated.positive?
        render json: { unread_count: 0 }
      end

      # Joins the organization, as the onboarding page's Accept does, and
      # makes it the current one. The client opens redirect_url.
      def accept
        invitation = @notification.organization_invitation
        organization = invitation.organization
        unless invitation.accept!(current_user)
          return render json: { success: false, errors: [ "This invitation can no longer be accepted." ] }, status: :unprocessable_entity
        end

        remember_current_organization(organization)
        session.delete(:last_channel_id) # The last channel belongs to the previous organization
        UserNotification.broadcast_changed(current_user)
        render json: {
          success: true,
          organization: { id: organization.id, name: organization.name },
          redirect_url: "/organizations/#{organization.id}",
          message: "Welcome to #{organization.name}!"
        }
      end

      # Turns the invitation down: it is deleted, so the owner sees it gone
      # from the pending list and can invite again, and the audit log says
      # who declined
      def decline
        invitation = @notification.organization_invitation
        metadata = { email: invitation.email, role: invitation.role }
        OrganizationInvitation.transaction do
          invitation.destroy!
          AuditEvent.record!(organization: invitation.organization, actor: current_user,
            action: "member_invitation_declined", metadata: metadata)
        end
        UserNotification.broadcast_changed(current_user)
        render json: { success: true }
      end

      private

      # Only one still listed: an answered, rescinded or expired invitation,
      # or one for another email, is a 404
      def set_notification
        @notification = UserNotification.listed(current_user).find(params[:id])
      end
    end
  end
end
