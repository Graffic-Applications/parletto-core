class MentionParserService
  # Parse mentions from a message's ActionText content and create Mention records
  #
  # @param message [Message] The message to parse mentions from
  # @param organization [Organization] The organization to search for users in
  # @param sender_user [User] The user who sent the message (to skip self-mentions)
  # @return [Array<Mention>] Array of created or found mention records
  def self.parse_and_create(message:, organization:, sender_user:)
    new(message: message, organization: organization, sender_user: sender_user).parse_and_create
  end

  attr_reader :message, :organization, :sender_user

  def initialize(message:, organization:, sender_user:)
    @message = message
    @organization = organization
    @sender_user = sender_user
  end

  def parse_and_create
    html_content = message.content.to_s
    return [] if html_content.blank?

    mentions_created = []

    # Parse HTML to find mention spans
    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)

    # Try multiple selectors - Trix might store mentions differently
    # TODO: check which of these is right and delete the others
    mention_spans = doc.css("span.mention")
    mention_attrs = doc.css('span[data-trix-attribute="mention"], span[mention]')

    # Combine both approaches
    all_mentions = mention_spans + mention_attrs

    all_mentions.each do |span|
      mention_text = span.text.strip.gsub(/^@/, "")
      next if mention_text.blank?

      user = organization.users.find_by(name: mention_text)
      next unless user
      next if user == sender_user # Skip self-mentions

      mention = message.mentions.find_or_create_by(user: user)
      mentions_created << mention

      Rails.logger.debug "Created mention for user #{user.id} (#{user.name}) in message #{message.id}"
    end

    # Fallback: if no mention spans found, try parsing plain text
    # This handles cases where Trix might not persist the mention attribute
    # TODO: check if this is still needed and remove if not
    if all_mentions.empty?
      content_text = message.content.to_plain_text
      mention_pattern = /@([\w]+(?:\s+[\w]+)*)/
      mentioned_usernames = content_text.scan(mention_pattern).flatten.uniq

      mentioned_usernames.each do |username|
        username = username.strip
        next if username.blank?

        user = organization.users.find_by(name: username)
        next unless user
        next if user == sender_user # Skip self-mentions

        mention = message.mentions.find_or_create_by(user: user)
        mentions_created << mention unless mentions_created.include?(mention)

        Rails.logger.debug "Created mention from plain text for user #{user.id} (#{user.name}) in message #{message.id}"
      end
    end

    mentions_created
  end
end
