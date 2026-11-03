# Sends one new message to one outgoing webhook (PCORE-272) and posts the
# "text" of its JSON response, if any, back to the channel as the webhook's
# reply. The request goes through SafeHttpFetcher#post: only to public
# addresses, never following a redirect, within 5 seconds.
#
# A failed delivery is tried once more; when that fails too it is recorded on
# the webhook (last status, error and time), which disables it after
# OutgoingWebhook::MAX_CONSECUTIVE_FAILURES in a row.
class OutgoingWebhookJob < ApplicationJob
  class DeliveryFailed < StandardError
    attr_reader :status

    def initialize(message, status: nil)
      super(message)
      @status = status
    end
  end

  USER_AGENT = "ParlettoBot/1.0 (outgoing webhook)".freeze
  MAX_RESPONSE_BYTES = 64.kilobytes
  RETRY_WAIT = 10.seconds

  queue_as :default

  discard_on ActiveJob::DeserializationError

  retry_on DeliveryFailed, wait: RETRY_WAIT, attempts: 2 do |job, error|
    # Gone if it was deleted meanwhile
    OutgoingWebhook.find_by(id: job.arguments.first.id)&.record_failure!(error.message, status: error.status)
  end

  # Enqueues one job per webhook sending +message+'s channel. Called right
  # after a message is created; it never raises, so posting never fails
  # because of a webhook.
  def self.enqueue_for(message)
    return if message.app_message? || message.user.bot? || !message.channel.public_channel?

    OutgoingWebhook.for_channel(message.channel).find_each do |webhook|
      perform_later(webhook, message)
    end
  rescue StandardError => e
    Rails.logger.error "[OutgoingWebhookJob] Could not enqueue for message #{message.id}: #{e.class}: #{e.message}"
  end

  def perform(webhook, message)
    return if webhook.disabled? || !webhook.sends?(message)

    trigger_word = webhook.trigger_word_for(message.plain_text)
    return if trigger_word.nil?

    fetcher = SafeHttpFetcher.new(max_bytes: MAX_RESPONSE_BYTES, user_agent: USER_AGENT)
    response = deliver(webhook, message, trigger_word, fetcher)
    webhook.record_success!(response.status)

    text = reply_text(response)
    reply(webhook, message, text) if text
  end

  private

  def deliver(webhook, message, trigger_word, fetcher)
    response = fetcher.post(webhook.url,
      body: URI.encode_www_form(webhook.payload_for(message, trigger_word: trigger_word)),
      content_type: "application/x-www-form-urlencoded")
    unless (200..299).cover?(response.status)
      raise DeliveryFailed.new("HTTP #{response.status}", status: response.status)
    end

    response
  rescue SafeHttpFetcher::Error => e
    raise DeliveryFailed, e.message
  end

  # The "text" of a JSON object response, or nil
  def reply_text(response)
    return nil if response.body.blank?

    json = JSON.parse(response.body.dup.force_encoding(Encoding::UTF_8))
    text = json["text"] if json.is_a?(Hash)
    text if text.is_a?(String) && text.strip.present?
  rescue JSON::ParserError, EncodingError
    nil
  end

  # The delivery worked, so a reply that can't be posted is recorded without
  # counting as a failure or being sent again
  def reply(webhook, message, text)
    posted = webhook.post_reply!(message.channel, text)
    return if posted.persisted?

    webhook.update_columns(last_error: "Reply not posted: #{posted.errors.full_messages.to_sentence}".truncate(OutgoingWebhook::MAX_ERROR_LENGTH),
      last_error_at: Time.current)
  end
end
