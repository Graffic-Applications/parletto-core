class MentionParserService
  # Parse mentions from a message's ActionText content and create Mention records
  #
  # @param message [Message] The message to parse mentions from
  # @param organization [Organization] The organization to search for users in
  # @param sender_user [User] The user who sent the message (to skip self-mentions)
  # @param parsers [Array<Symbol>] Parsing strategies to use (default: [:html, :plain_text])
  # @return [Array<Mention>] Array of created or found mention records
  def self.parse_and_create(message:, organization:, sender_user:, parsers: [ :html, :plain_text ])
    new(
      message: message,
      organization: organization,
      sender_user: sender_user,
      parsers: parsers
    ).parse_and_create
  end

  attr_reader :message, :organization, :sender_user, :parsers

  def initialize(message:, organization:, sender_user:, parsers: [ :html, :plain_text ])
    @message = message
    @organization = organization
    @sender_user = sender_user
    @parsers = parsers
  end

  def parse_and_create
    return [] if message.content.blank?

    usernames = extract_usernames
    return [] if usernames.empty?

    users = resolve_users(usernames)
    create_mentions(users)
  end

  private

  # Step 1: Extract usernames from message content using configured parsers
  def extract_usernames
    usernames = []

    parsers.each do |parser|
      case parser
      when :html
        usernames.concat(parse_html_mentions)
      when :plain_text
        usernames.concat(parse_plain_text_mentions)
      else
        Rails.logger.warn "Unknown parser strategy: #{parser}"
      end
    end

    usernames.uniq
  end

  # HTML parsing strategy: Extract mentions from HTML span elements
  def parse_html_mentions
    html_content = message.content.to_s
    return [] if html_content.blank?

    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)
    usernames = []

    # Try multiple selectors for Trix mentions
    # TODO: check which of these is right and delete the others
    mention_spans = doc.css("span.mention")
    mention_attrs = doc.css('span[data-trix-attribute="mention"], span[mention]')
    all_mentions = mention_spans + mention_attrs

    all_mentions.each do |span|
      username = normalize_username(span.text)
      usernames << username if username.present?
    end

    Rails.logger.debug "HTML parsing found #{usernames.size} mentions in message #{message.id}"
    usernames
  end

  # Plain text parsing strategy: Extract @mentions from plain text
  # TODO: check if this is still needed and remove if not
  def parse_plain_text_mentions
    content_text = message.content.to_plain_text
    return [] if content_text.blank?

    mention_pattern = /@([\w]+(?:\s+[\w]+)*)/
    mentioned_usernames = content_text.scan(mention_pattern).flatten.uniq.map(&:strip).reject(&:blank?)

    Rails.logger.debug "Plain text parsing found #{mentioned_usernames.size} mentions in message #{message.id}"
    mentioned_usernames
  end

  # Step 2: Resolve usernames to User objects
  def resolve_users(usernames)
    users = organization.users.where(name: usernames).to_a
    users.reject { |user| user == sender_user } # Skip self-mentions
  end

  # Step 3: Create Mention records for resolved users and auto-add to channel if not a member
  def create_mentions(users)
    mentions_created = []

    users.each do |user|
      mention = message.mentions.find_or_create_by(user: user)
      mentions_created << mention

      # Auto-add mentioned user to channel if they're not already a member
      channel = message.channel
      unless channel.channel_memberships.exists?(user: user)
        ChannelMembership.create!(channel: channel, user: user)
        Rails.logger.debug "Auto-added user #{user.id} (#{user.name}) to channel #{channel.id} via mention"
      end

      # Auto-create thread participation for mentioned users (notifications ON by default)
      # For root messages, use the message itself as root_message
      # For thread replies, use the thread_root
      root_message = message.thread_root_id.nil? ? message : message.thread_root
      if root_message
        ThreadParticipation.find_or_create_by!(user: user, root_message: root_message) do |tp|
          tp.muted = false
        end
        Rails.logger.debug "Auto-created thread participation for mentioned user #{user.id} (#{user.name}) in #{message.thread_root_id.nil? ? 'root' : 'thread'} message #{message.id}"
      end

      Rails.logger.debug "Created mention for user #{user.id} (#{user.name}) in message #{message.id}"
    end

    mentions_created
  end

  # Helper: Normalize username by removing @ prefix and whitespace
  def normalize_username(text)
    text.strip.gsub(/^@/, "").presence
  end
end
