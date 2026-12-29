# Sends new messages of chosen public channels to a URL, the way
# Slack's outgoing webhooks do, so a bot gets them pushed instead of polling.
# Owners (shown as admins) create and delete them in Organization Settings →
# Integrations.
#
# OutgoingWebhookJob POSTs each new top-level message or thread reply in its
# channels, as a Slack-format form, with the webhook's token so the receiver
# can tell the request is real. The token has to be sent every time, so it is
# stored with Active Record encryption rather than as a digest; it is still
# shown only once, at creation. With trigger words, only messages that start
# with one of them are sent.
#
# A member running a bot's slash command (CommandInvocation) is also sent, to
# every enabled webhook of the organization with "/name" among its trigger
# words, when it was run in a public channel.
#
# A comment on a document of one of its channels (DocumentComment) is sent
# when its trigger words include the event's name, "document.comment.created"
# (a comment opening a thread) or "document.comment.replied", with the same
# fields as a bot's event feed (DocumentCommentEventPresenter).
#
# A "text" in the JSON response is posted back to the channel as an app
# message under the webhook's name (stored with the creator as user, like an
# incoming webhook's). App messages and bots' messages are never sent, so two
# webhooks can't talk to each other forever.
#
# After MAX_CONSECUTIVE_FAILURES failed deliveries in a row it is disabled
# until an owner enables it again.
class OutgoingWebhook < ApplicationRecord
  TOKEN_BYTES = 24
  MAX_NAME_LENGTH = 80
  MAX_TRIGGER_WORDS = 10
  MAX_TRIGGER_WORD_LENGTH = 40
  MAX_ERROR_LENGTH = 255
  MAX_CONSECUTIVE_FAILURES = 10

  belongs_to :organization
  belongs_to :created_by, class_name: "User"
  has_many :outgoing_webhook_channels, dependent: :delete_all
  has_many :channels, through: :outgoing_webhook_channels

  encrypts :token

  validates :name, presence: true, length: { maximum: MAX_NAME_LENGTH }
  validates :token, presence: true
  validate :url_sendable
  validate :channels_sendable
  validate :trigger_words_valid

  before_validation { self.name = name.to_s.squish }
  before_validation { self.url = url.to_s.strip }

  scope :enabled, -> { where(disabled_at: nil) }

  # The enabled webhooks sending +channel+'s messages
  def self.for_channel(channel)
    enabled.where(id: OutgoingWebhookChannel.where(channel_id: channel.id).select(:outgoing_webhook_id))
  end

  def generate_token
    self.token = SecureRandom.urlsafe_base64(TOKEN_BYTES)
  end

  def disabled?
    disabled_at.present?
  end

  def trigger_word_list
    trigger_words.to_s.split("\n")
  end

  # Takes a list or a comma-separated string. Blank words and repeats are dropped.
  def trigger_word_list=(words)
    words = words.split(",") if words.is_a?(String)
    list = Array(words).map { |word| word.to_s.squish }.reject(&:blank?).uniq(&:downcase)
    self.trigger_words = list.empty? ? nil : list.join("\n")
  end

  # The trigger word +text+ starts with, ignoring case: "" when the webhook
  # has none (every message is sent), nil when it has some and none matches.
  def trigger_word_for(text)
    words = trigger_word_list
    return "" if words.empty?

    text = text.to_s.lstrip.downcase
    words.find { |word| text.start_with?(word.downcase) }
  end

  # Whether +message+ is one this webhook sends: a new message of one of its
  # channels, still public and active, by a person
  def sends?(message)
    channel = message.channel
    return false if message.deleted? || message.app_message? || message.user.bot?
    return false unless channel.public_channel? && !channel.archived? && !channel.deleted?

    outgoing_webhook_channels.exists?(channel_id: channel.id)
  end

  # The trigger word "/name" when one of the trigger words is exactly that
  # command (ignoring case), else nil. A webhook without trigger words gets
  # no commands.
  def command_trigger_word_for(name)
    command = "/#{name}"
    trigger_word_list.find { |word| word.casecmp?(command) } && command
  end

  # Whether +invocation+, a member running a bot's slash command, is one this
  # webhook sends: its trigger words include the command and it was run in a
  # public, active channel of the organization. Unlike messages, the channel
  # doesn't have to be one of the webhook's.
  def sends_command?(invocation)
    channel = invocation.channel
    return false unless channel.organization_id == organization_id
    return false unless channel.public_channel? && !channel.archived? && !channel.deleted?

    command_trigger_word_for(invocation.name).present?
  end

  # The trigger word naming +comment+'s event when this webhook has it (as
  # typed, ignoring case), else nil
  def document_comment_trigger_word_for(event)
    trigger_word_list.find { |word| word.casecmp?(event) } && event
  end

  # Whether +comment+ is one this webhook sends: its event is among the
  # trigger words, it is on a document of one of its channels, still public
  # and active, and a person wrote it
  def sends_document_comment?(comment, event)
    channel = comment.thread.channel_document.channel
    return false if document_comment_trigger_word_for(event).nil? || comment.author.nil? || comment.author.bot?
    return false unless channel.public_channel? && !channel.archived? && !channel.deleted?

    outgoing_webhook_channels.exists?(channel_id: channel.id)
  end

  # The event's fields (author as author[id] and author[name]) with the
  # webhook's own, sent as a form like a message; the event name is the
  # trigger word
  def payload_for_document_comment(event_fields)
    channel = Channel.find(event_fields[:channel_id])
    author = event_fields[:author] || {}
    {
      token: token,
      team_id: organization.id.to_s,
      team_domain: organization.name,
      service_id: id.to_s,
      channel_name: channel.name,
      trigger_word: event_fields[:event],
      **event_fields.except(:author).transform_values { |value| value&.to_s },
      "author[id]": author[:id]&.to_s,
      "author[name]": author[:name]
    }.compact
  end

  # The Slack-format fields for +message+, sent as a form
  def payload_for(message, trigger_word:)
    {
      token: token,
      team_id: organization.id.to_s,
      team_domain: organization.name,
      service_id: id.to_s,
      channel_id: message.channel_id.to_s,
      channel_name: message.channel.name,
      timestamp: format("%.6f", message.created_at.to_f),
      message_id: message.id.to_s,
      thread_ts: message.thread_root_id&.then { |root_id| format("%.6f", message.thread_root.created_at.to_f) },
      thread_root_id: message.thread_root_id&.to_s,
      user_id: message.user_id.to_s,
      user_name: message.user.name,
      text: message.plain_text.to_s,
      trigger_word: trigger_word
    }.compact
  end

  # The same fields for a slash command run, with "/name text" as the text
  # and the command as the trigger word. It has no message_id: it is
  # command and command_invocation_id instead.
  def payload_for_command(invocation)
    command = "/#{invocation.name}"
    {
      token: token,
      team_id: organization.id.to_s,
      team_domain: organization.name,
      service_id: id.to_s,
      channel_id: invocation.channel_id.to_s,
      channel_name: invocation.channel.name,
      timestamp: format("%.6f", invocation.created_at.to_f),
      user_id: invocation.user_id.to_s,
      user_name: invocation.user.name,
      text: [ command, invocation.text.presence ].compact.join(" "),
      trigger_word: command,
      command: command,
      command_invocation_id: invocation.id.to_s
    }
  end

  # Posts +text+ to +channel+ as the webhook's reply, a plain-text app message
  # like an incoming webhook's. Returns the message, saved or with errors.
  def post_reply!(channel, text)
    message = channel.messages.build(user: created_by, app_name: name, content: IncomingWebhook.html_for(text))
    return message unless message.save

    LinkPreviewJob.enqueue_for(message)
    MessageNotificationService.broadcast(message: message, organization: organization)
    message
  end

  def record_success!(status)
    update_columns(last_status: status, last_delivered_at: Time.current, consecutive_failures: 0)
  end

  # Disables it after MAX_CONSECUTIVE_FAILURES in a row
  def record_failure!(error, status: nil)
    failures = consecutive_failures + 1
    now = Time.current
    update_columns(
      last_status: status,
      last_error: error.to_s.truncate(MAX_ERROR_LENGTH),
      last_error_at: now,
      consecutive_failures: failures,
      disabled_at: failures >= MAX_CONSECUTIVE_FAILURES ? (disabled_at || now) : disabled_at
    )
  end

  def enable!
    update_columns(disabled_at: nil, consecutive_failures: 0)
  end

  private

  def url_sendable
    uri = URI.parse(url)
    unless uri.is_a?(URI::HTTPS) && uri.host.present?
      return errors.add(:url, "must be an https URL")
    end
    errors.add(:url, "can't contain a user name or password") if uri.userinfo.present?
    errors.add(:url, "must use the default port") unless uri.port == 443
    errors.add(:url, "is too long") if url.length > SafeHttpFetcher::MAX_URL_LENGTH
    errors.add(:url, "can't point at a private address") if private_address?(uri.hostname)
  rescue URI::InvalidURIError
    errors.add(:url, "must be an https URL")
  end

  # Only an IP literal or localhost is caught here; hostnames are resolved
  # and checked by SafeHttpFetcher at every delivery
  def private_address?(host)
    return true if host.casecmp?("localhost") || host.downcase.end_with?(".localhost")

    IPAddr.new(host)
    SafeHttpFetcher.blocked_ip?(host)
  rescue IPAddr::Error
    false
  end

  def channels_sendable
    return errors.add(:channels, "must include at least one channel") if channels.empty?

    sendable = channels.all? do |channel|
      channel.organization_id == organization_id && channel.public_channel? && !channel.archived? && !channel.deleted?
    end
    errors.add(:channels, "must be public channels of this organization") unless sendable
  end

  def trigger_words_valid
    words = trigger_word_list
    errors.add(:trigger_words, "can be at most #{MAX_TRIGGER_WORDS}") if words.size > MAX_TRIGGER_WORDS
    if words.any? { |word| word.length > MAX_TRIGGER_WORD_LENGTH }
      errors.add(:trigger_words, "can be at most #{MAX_TRIGGER_WORD_LENGTH} characters each")
    end
  end
end
