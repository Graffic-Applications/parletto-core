# POST /hooks/:token with {"text": "..."} (Slack's field name) posts the text
# into the webhook's channel (PCORE-229). For scripts, CI and monitoring, so
# no session and no CSRF token: the secret URL is the credential. An unknown
# or revoked token and an archived or deleted channel are all 404.
#
# Slack-format payloads work unchanged (PCORE-237): a JSON body, or a form
# with the JSON in a "payload" field (Slack's legacy form). Without "text",
# the text of blocks and attachments is posted (IncomingWebhook.text_from).
#
# Answers: JSON with 201 by default. A request that asks for text (Accept:
# text/plain) or uses the "payload" form gets plain text, "ok" with 200 like
# Slack, since tools written for Slack's legacy form may check for exactly that.
#
# The token reaches this controller through the env, not params:
# IncomingWebhookTokenFilter takes it out of the path before it is logged.
class IncomingWebhooksController < ActionController::API
  MAX_BODY_BYTES = 16.kilobytes

  rate_limit to: 30, within: 1.minute, by: -> { IncomingWebhook.digest(token) }, with: -> { rate_limited }

  def create
    return payload_too_large if too_large?

    webhook = IncomingWebhook.find_by_token(token)
    return not_found unless webhook&.active?

    payload = slack_payload
    return unprocessable([ "payload is not valid JSON" ]) if payload.nil?

    text = IncomingWebhook.text_from(payload)
    return unprocessable([ "text is required" ]) if text.nil?

    message = webhook.post!(text)
    if !message.persisted?
      unprocessable(message.errors.full_messages)
    elsif wants_text?
      render plain: "ok", status: :ok
    else
      render json: { ok: true, message_id: message.id }, status: :created
    end
  end

  private

  def token
    request.env[IncomingWebhookTokenFilter::ENV_KEY]
  end

  # The parameters, or the object in the "payload" form field. Nil if that
  # field isn't a JSON object.
  def slack_payload
    return params.to_unsafe_h unless form_payload?

    payload = JSON.parse(params[:payload])
    payload if payload.is_a?(Hash)
  rescue JSON::ParserError
    nil
  end

  def too_large?
    request.content_length.to_i > MAX_BODY_BYTES
  end

  def form_payload?
    params[:payload].is_a?(String)
  end

  # An oversize body isn't parsed to find out
  def wants_text?
    request.accepts.first == Mime[:text] || (!too_large? && form_payload?)
  end

  def not_found
    error("Not found", :not_found)
  end

  def unprocessable(errors)
    return render(plain: errors.join(", "), status: :unprocessable_entity) if wants_text?

    render json: { ok: false, errors: errors }, status: :unprocessable_entity
  end

  def payload_too_large
    error("Payload too large", :content_too_large)
  end

  def rate_limited
    error("Too many requests", :too_many_requests)
  end

  def error(message, status)
    return render(plain: message, status: status) if wants_text?

    render json: { ok: false, error: message }, status: status
  end
end
