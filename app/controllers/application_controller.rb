class ApplicationController < ActionController::Base
  # Only allow modern browsers supporting webp images, web push, badges, import maps, CSS nesting, and CSS :has.
  allow_browser versions: :modern

  # Changes to the importmap will invalidate the etag for HTML responses
  stale_when_importmap_changes
  
  # Authentication helpers
  helper_method :current_user, :logged_in?
  
  # Load chat rooms for sidebar
  before_action :load_chat_rooms_for_sidebar, if: :logged_in?
  
  private
  
  def current_user
    @current_user ||= User.find(session[:user_id]) if session[:user_id]
  rescue ActiveRecord::RecordNotFound
    session[:user_id] = nil
  end
  
  def logged_in?
    !current_user.nil?
  end
  
  def log_in(user)
    session[:user_id] = user.id
    @current_user = user
  end
  
  def log_out
    session.delete(:user_id)
    @current_user = nil
    flash[:success] = "You have been logged out."
  end
  
  def require_login
    unless logged_in?
      flash[:danger] = "Please log in to access this page."
      redirect_to login_path
    end
  end
  
  def load_chat_rooms_for_sidebar
    @chat_rooms = ChatRoom.all.order(:name)
  end
end
