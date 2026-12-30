module ErrorHandler
  extend ActiveSupport::Concern

  included do
    # Handle common exceptions with standardized responses.
    # rescue_from checks handlers bottom-up, so the StandardError catch-all must
    # be registered first. Anything below it would be shadowed in production.
    rescue_from StandardError, with: :handle_standard_error
    rescue_from ActiveRecord::RecordNotFound, with: :handle_record_not_found
    rescue_from ActiveRecord::RecordInvalid, with: :handle_record_invalid
    rescue_from ActionController::ParameterMissing, with: :handle_parameter_missing
    rescue_from ActionController::InvalidAuthenticityToken, with: :handle_invalid_authenticity_token
    rescue_from MembershipPolicy::Denied, UploadPolicy::Denied, with: :handle_policy_denied
  end

  # Helper method to render consistent JSON error responses
  def render_error(errors:, status: :unprocessable_entity, message: nil)
    error_array = errors.is_a?(Array) ? errors : [ errors ]
    error_array = [ message ] if message && error_array.empty?

    respond_to do |format|
      format.json do
        render json: {
          success: false,
          errors: error_array
        }, status: status
      end
      format.html do
        flash[:danger] = error_array.first || "An error occurred"
        redirect_back(fallback_location: error_fallback_location)
      end
    end
  end

  # Helper method to render success JSON responses
  def render_success(data: {}, status: :ok)
    respond_to do |format|
      format.json do
        render json: {
          success: true,
          **data
        }, status: status
      end
      format.html do
        redirect_back(fallback_location: error_fallback_location)
      end
    end
  end

  private

  # Override this method in controllers to customize the fallback location
  def error_fallback_location
    root_path
  end

  def handle_record_not_found(exception)
    Rails.logger.error "Record not found: #{exception.message}"

    respond_to do |format|
      format.json do
        render json: {
          success: false,
          errors: [ "Record not found" ]
        }, status: :not_found
      end
      format.html do
        flash[:danger] = "The requested resource was not found."
        redirect_back(fallback_location: error_fallback_location)
      end
    end
  end

  def handle_record_invalid(exception)
    Rails.logger.error "Record invalid: #{exception.message}"
    errors = exception.record.errors.full_messages

    respond_to do |format|
      format.json do
        render json: {
          success: false,
          errors: errors
        }, status: :unprocessable_entity
      end
      format.html do
        flash[:danger] = errors.join(", ")
        redirect_back(fallback_location: error_fallback_location)
      end
    end
  end

  def handle_parameter_missing(exception)
    Rails.logger.error "Parameter missing: #{exception.message}"

    respond_to do |format|
      format.json do
        render json: {
          success: false,
          errors: [ "Missing required parameter: #{exception.param}" ]
        }, status: :bad_request
      end
      format.html do
        flash[:danger] = "Missing required information."
        redirect_back(fallback_location: error_fallback_location)
      end
    end
  end

  # A missing or stale CSRF token is a client problem (usually an old tab or an
  # expired session), so answer 422 like Rails does and don't log it as an error
  def handle_invalid_authenticity_token(exception)
    Rails.logger.warn "Invalid authenticity token: #{exception.message}"
    message = "Your session expired. Please try again."

    respond_to do |format|
      format.json do
        # The web app asks for the session's token and sends it again
        # (lib/utils/csrf.ts)
        render json: {
          success: false,
          errors: [ message ],
          code: "invalid_csrf_token"
        }, status: :unprocessable_entity
      end
      format.html do
        flash[:danger] = message
        redirect_to login_path
      end
      format.any { head :unprocessable_entity }
    end
  end

  # A host's MembershipPolicy or UploadPolicy said no: its reason is the
  # message, as a 403. "errors" carries it too, which every client
  # already shows; "code" tells the two policies apart.
  def handle_policy_denied(exception)
    respond_to do |format|
      format.json do
        render json: {
          success: false,
          error: exception.message,
          errors: [ exception.message ],
          code: exception.code
        }, status: :forbidden
      end
      format.html do
        flash[:danger] = exception.message
        redirect_back(fallback_location: error_fallback_location)
      end
      format.any { render plain: exception.message, status: :forbidden }
    end
  end

  def handle_standard_error(exception)
    Rails.logger.error "Standard error: #{exception.message}"
    Rails.logger.error exception.backtrace.join("\n") if exception.backtrace

    # In development and test, re-raise to show detailed errors
    raise exception if Rails.env.local?

    respond_to do |format|
      format.json do
        render json: {
          success: false,
          errors: [ "An unexpected error occurred. Please try again later." ]
        }, status: :internal_server_error
      end
      format.html do
        if request.get? || request.head?
          # The page it would go back to most likely fails the same way: on a
          # full disk /login went to /, which sent it back to /login (PCORE-480)
          render file: Rails.public_path.join("500.html"), layout: false, status: :internal_server_error
        else
          flash[:danger] = "An unexpected error occurred. Please try again later."
          redirect_back(fallback_location: error_fallback_location)
        end
      end
    end
  end
end
