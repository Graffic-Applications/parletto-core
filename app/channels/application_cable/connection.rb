module ApplicationCable
  class Connection < ActionCable::Connection::Base
    identified_by :current_user

    def connect
      self.current_user = find_verified_user
    end

    private

    def find_verified_user
      # For Action Cable, we need to access the session through the request
      user_id = request.session[:user_id]
      Rails.logger.info "Action Cable: Looking for user with ID: #{user_id}"

      if verified_user = User.find_by(id: user_id)
        Rails.logger.info "Action Cable: Found user: #{verified_user.name}"
        verified_user
      else
        Rails.logger.info "Action Cable: User not found, rejecting connection"
        reject_unauthorized_connection
      end
    end
  end
end
