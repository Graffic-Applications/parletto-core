# Changing a user's email or password needs their current password, so an
# unattended session (or a script running in it) can't take the account over.
# Name, description and preferences save without it.
module CurrentPasswordConfirmation
  extend ActiveSupport::Concern

  CURRENT_PASSWORD_INCORRECT = "Current password is incorrect".freeze

  private

  # A blank password is ignored by has_secure_password, and the profile form
  # always sends the email, so only a real change counts.
  def credential_change?(attributes)
    return true if attributes[:password].present?
    return false unless attributes.key?(:email)

    User.normalize_value_for(:email, attributes[:email].to_s) != current_user.email
  end

  # Accepted at the top level or inside the user params.
  def current_password_confirmed?
    password = params[:current_password].presence || params.dig(:user, :current_password).presence
    password.present? && current_user.authenticate(password).present?
  end

  # A new password gets the same rules as everywhere else (User validates
  # every password it is given). A saved new password goes in the audit log
  # of each of the user's organizations (PCORE-282).
  def update_current_user(attributes)
    User.transaction do
      updated = current_user.update(attributes)
      if updated && current_user.saved_change_to_password_digest?
        AuditEvent.record_for_organizations_of!(current_user, action: "password_changed", metadata: { via: "settings" })
      end
      updated
    end
  end

  # A new password signs the user out everywhere except here.
  def sign_out_other_sessions
    current_user.sessions.where.not(id: Current.session.id).destroy_all
  end
end
