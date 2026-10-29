# POST /hooks/:token with {"text": "..."} (Slack's field name) posts the text
# into the webhook's channel (PCORE-229). For scripts, CI and monitoring, so
# no session and no CSRF token: the secret URL is the credential. An unknown
# or revoked token and an archived or deleted channel are all 404.
#
# The token reaches this controller through the env, not params:
# IncomingWebhookTokenFilter takes it out of the path before it is logged.
class IncomingWebhooksController < ActionController::API
  MAX_BODY_BYTES = 16.kilobytes

  rate_limit to: 30, within: 1.minute, by: -> { IncomingWebhook.digest(token) }, with: -> { rate_limited }

  def create
    return payload_too_large if request.content_length.to_i > MAX_BODY_BYTES

    webhook = IncomingWebhook.find_by_token(token)
    return not_found unless webhook&.active?

    text = params[:text]
    return unprocessable([ "text is required" ]) unless text.is_a?(String) && text.strip.present?

    message = webhook.post!(text)
    if message.persisted?
      render json: { ok: true, message_id: message.id }, status: :created
    else
      unprocessable(message.errors.full_messages)
    end
  end

  private

  def token
    request.env[IncomingWebhookTokenFilter::ENV_KEY]
  end

  def not_found
    render json: { ok: false, error: "Not found" }, status: :not_found
  end

  def unprocessable(errors)
    render json: { ok: false, errors: errors }, status: :unprocessable_entity
  end

  def payload_too_large
    render json: { ok: false, error: "Payload too large" }, status: :content_too_large
  end

  def rate_limited
    render json: { ok: false, error: "Too many requests" }, status: :too_many_requests
  end
end
