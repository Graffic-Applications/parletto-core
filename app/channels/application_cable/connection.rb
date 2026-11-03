module ApplicationCable
  class Connection < ActionCable::Connection::Base
    # By session too, so signing a session out can drop its open websocket
    # (Session#disconnect_cable, PCORE-277)
    identified_by :current_user, :current_session

    def connect
      set_current_session || reject_unauthorized_connection
    end

    private
      # The session cookie, as for HTTP requests: a signed-out (deleted) or
      # expired session is rejected
      def set_current_session
        session = Session.find_by(id: cookies.signed[:session_id])
        return if session.nil? || session.expired?

        self.current_session = session
        self.current_user = session.user
      end
  end
end
