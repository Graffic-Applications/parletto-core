class MentionParserService
  # Parse mentions from a message's ActionText content and create Mention records
  #
  # @param message [Message] The message to parse mentions from
  # @param organization [Organization] The organization to search for users in
  # @param sender_user [User] The user who sent the message (to skip self-mentions)
  # @param parsers [Array<Symbol>] Parsing strategies to use (default: [:html])
  # @param audit [Boolean] Log people the mention adds to a private channel
  # @return [Array<Mention>] Array of created or found mention records
  def self.parse_and_create(message:, organization:, sender_user:, parsers: [ :html ], audit: true)
    new(
      message: message,
      organization: organization,
      sender_user: sender_user,
      parsers: parsers,
      audit: audit
    ).parse_and_create
  end

  attr_reader :message, :organization, :sender_user, :parsers, :audit

  def initialize(message:, organization:, sender_user:, parsers: [ :html ], audit: true)
    @message = message
    @organization = organization
    @sender_user = sender_user
    @parsers = parsers
    @audit = audit
  end

  # @channel notifies every member of the channel, @here only those online.
  # Both win over a user named "channel" or "here".
  KEYWORDS = %w[channel here].freeze
  KEYWORD_PATTERN = /(?<![\w@.])@(channel|here)(?![\w-])/i

  def parse_and_create
    return [] if message.content.body.blank?

    usernames = extract_usernames
    keywords = extract_keywords(usernames)
    groups = extract_groups(usernames)
    # Like the keywords, a group handle wins over a person of that name
    taken = KEYWORDS + groups.map(&:handle)
    usernames = usernames.reject { |name| taken.include?(name.downcase) }

    users = usernames.empty? ? [] : resolve_users(usernames)
    message.unresolved_mentions = unresolved_users(usernames, users)
    users |= resolve_group_bots(groups)
    # Not in a DM, anyone who blocked the sender (UserBlock)
    users = users.reject { |user| message.blocked_recipient_ids.include?(user.id) }
    mentions = users.empty? ? [] : create_mentions(users)
    mentions + create_keyword_mentions(keywords, groups) + create_notification_keyword_mentions
  end

  private

  # The keywords in the message: typed as text, or picked from the
  # suggestions (a mention chip named after the keyword). DMs have none.
  def extract_keywords(usernames)
    return [] if message.channel.dm?

    chips = usernames.map(&:downcase) & KEYWORDS
    typed = typed_text.scan(KEYWORD_PATTERN).flatten.map(&:downcase)
    (chips + typed).uniq
  end

  # The organization's user groups mentioned by handle, typed or
  # picked from the suggestions, like the keywords. DMs have none.
  def extract_groups(usernames)
    return [] if message.channel.dm?

    handles = usernames.map(&:downcase) + typed_text.scan(UserGroup::HANDLE_PATTERN).flatten.map(&:downcase)
    handles -= KEYWORDS
    return [] if handles.empty?

    organization.user_groups.where(handle: handles.uniq).to_a
  end

  # The message as plain text. Mention chips are left out, so
  # "@Channel Team" is not @channel
  def typed_text
    @typed_text ||= begin
      text = ActionText::Content.new(message.content.body.to_html).fragment
        .replace(Message::MENTION_ATTACHMENT_SELECTOR) { " " }
      ActionText::Content.new(text).to_plain_text
    end
  end

  # One Mention per recipient, and nothing else: unlike @name nobody is added
  # to the channel or to a thread. Members who muted the channel, or the
  # thread for a reply, are left out, so mute keeps working as before.
  # A group mentions its members who are in the channel.
  def create_keyword_mentions(keywords, groups)
    return [] if keywords.empty? && groups.empty?

    memberships = message.channel.channel_memberships.unmuted.where.not(user_id: sender_user.id)
    user_ids = memberships.pluck(:user_id)
    unless keywords.include?("channel")
      wanted = keywords.include?("here") ? Presence.online_user_ids(organization) : []
      wanted |= UserGroupMembership.where(user_group: groups).pluck(:user_id) if groups.any?
      user_ids &= wanted
    end
    if message.thread_root_id
      user_ids -= ThreadParticipation.where(root_message_id: message.thread_root_id, muted: true).pluck(:user_id)
    end

    organization.users.active.where(id: user_ids).map do |user|
      message.mentions.find_or_create_by(user: user)
    end
  end

  # Members with one of their notification keywords in the message
  # get a Mention, like @channel: nobody is added to the channel
  # or a thread, and members who muted the channel, or the thread for a
  # reply, are left out. Never the author's own message. A bot's keywords
  # count too: its user is in no organization, so it is found
  # through the organization's active bots.
  def create_notification_keyword_mentions
    memberships = message.channel.channel_memberships.unmuted
    memberships = memberships.where.not(user_id: message.author.id) if message.author
    user_ids = memberships.pluck(:user_id)
    if message.thread_root_id
      user_ids -= ThreadParticipation.where(root_message_id: message.thread_root_id, muted: true).pluck(:user_id)
    end
    user_ids = NotificationKeyword.matching_user_ids(typed_text, user_ids - message.blocked_recipient_ids.to_a)
    return [] if user_ids.empty?

    users = organization.users.active.where(id: user_ids).to_a +
      User.where(id: user_ids).where(id: organization.bots.active.select(:user_id)).to_a
    users.map do |user|
      message.mentions.find_or_create_by(user: user)
    end
  end

  # Step 1: Extract usernames from message content using configured parsers
  def extract_usernames
    usernames = []

    parsers.each do |parser|
      case parser
      when :html
        usernames.concat(parse_html_mentions)
      else
        Rails.logger.warn "Unknown parser strategy: #{parser}"
      end
    end

    usernames.uniq
  end

  # HTML parsing strategy: Extract @mentions from action-text-attachment elements
  def parse_html_mentions
    content_html = message.content.to_s
    return [] if content_html.blank?

    mentioned_usernames = []

    # Use Nokogiri to parse HTML and find all action-text-attachment elements
    doc = Nokogiri::HTML::DocumentFragment.parse(content_html)
    doc.css("action-text-attachment").each do |element|
      # Check if this is a mention attachment by looking at content-type
      content_type = element[:'content-type'] || element[:content_type]
      next unless content_type.to_s == "text/x-mention"

      # Extract the content attribute (which contains HTML-encoded content)
      encoded_content = element[:content] || element["content"]
      next if encoded_content.blank?

      # Decode HTML entities (e.g., &quot; -> ")
      require "cgi"
      decoded_content = CGI.unescapeHTML(encoded_content)

      # Parse the decoded content to extract the username from the span
      # Format: <span class="mention">@Hello 2</span>
      mention_doc = Nokogiri::HTML::DocumentFragment.parse(decoded_content)
      mention_doc.css("span.mention").each do |mention_span|
        text = mention_span.text.strip
        if text.start_with?("@")
          username = normalize_username(text)
          mentioned_usernames << username if username.present?
        end
      end
    end

    # Additionally support simple @username spans in the rendered HTML
    # e.g. <span>@Test User Two</span>
    doc.css("span").each do |span|
      text = span.text.to_s.strip
      next unless text.start_with?("@")

      username = normalize_username(text)
      mentioned_usernames << username if username.present?
    end

    mentioned_usernames.uniq.tap do |usernames|
      Rails.logger.debug "HTML parsing found #{usernames.size} mentions in message #{message.id}"
    end
  end

  # Step 2: Resolve usernames to User objects. Someone outside the channel
  # is mentioned, and added, only if the sender may add members to it,
  # so a DM or a private channel never pulls anyone in for a
  # plain member. A mention doesn't pull a guest into a channel they weren't
  # added to either.
  def resolve_users(usernames)
    users = organization.users.where(name: usernames)
    users = if adds_members?
      outside_guests = organization.organization_memberships.guests.where.not(user_id: channel_member_ids).select(:user_id)
      users.where.not(id: outside_guests)
    else
      users.where(id: channel_member_ids)
    end
    (users.to_a + resolve_bots(usernames))
      .reject { |user| user == sender_user } # Skip self-mentions
  end

  # Those named who are not in the channel and are not added to it either:
  # the sender may not add members, or they are a guest outside it. They
  # get no Mention and are not notified; the sender is told (PCORE-917).
  def unresolved_users(usernames, resolved)
    return [] if usernames.empty?

    named = organization.users.active.where(name: usernames).to_a +
      User.where(name: usernames).where(id: organization.bots.active.select(:user_id)).to_a
    member_ids = channel_member_ids.pluck(:user_id)
    named.reject { |user| user == sender_user || resolved.include?(user) || member_ids.include?(user.id) }.uniq
  end

  # The organization's active bots can be mentioned too, and
  # added like a person. Their users are in no organization, so
  # they're looked up through the organization's bots.
  def resolve_bots(usernames)
    bots = User.where(name: usernames).where(id: organization.bots.active.select(:user_id))
    bots = bots.where(id: channel_member_ids) unless adds_members?
    bots.to_a
  end

  # A group's active bots are mentioned as by name: added to the
  # channel only if the sender may add members. Its people are mentioned by
  # create_keyword_mentions, which leaves the bots out: they're in no
  # organization.
  def resolve_group_bots(groups)
    return [] if groups.empty?

    bot_ids = organization.bots.active.select(:user_id)
    bots = User.where(id: UserGroupMembership.where(user_group: groups, user_id: bot_ids).select(:user_id))
    bots = bots.where(id: channel_member_ids) unless adds_members?
    bots.where.not(id: sender_user.id).to_a
  end

  def adds_members?
    return @adds_members if defined?(@adds_members)

    @adds_members = message.channel.members_addable_by?(sender_user)
  end

  def channel_member_ids
    message.channel.channel_memberships.select(:user_id)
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
        # A private channel logs it as the sender adding them,
        # except in a Slack import, which replays history rather than granting access
        ChannelMembership.transaction do
          ChannelMembership.create!(channel: channel, user: user)
          if audit
            AuditEvent.record_channel_membership!("channel_member_added", channel: channel, actor: sender_user, user: user)
          end
        end
        # Their sidebar lists it without a reload, as when added by hand. A
        # bot hears of it from its event feed.
        broadcast_new_channel_to(user, channel) unless user.bot?
        Rails.logger.debug "Auto-added user #{user.id} (#{user.name}) to channel #{channel.id} via mention"
      end
      # A bot follows no threads: it reads the mention from its event feed
      next if user.bot?

      # Auto-create thread participation for mentioned users (notifications ON by default)
      # For root messages, use the message itself as root_message
      # For thread replies, use the thread_root
      root_message = message.thread_root_id.nil? ? message : message.thread_root
      if root_message
        # One created for a reply missed UnreadTracker, so it counts the reply itself
        ThreadParticipation.find_or_create_by!(user: user, root_message: root_message) do |tp|
          tp.muted = false
          tp.unread_count = 1 if message.thread_root_id.present? && message.author != user
        end
        Rails.logger.debug "Auto-created thread participation for mentioned user #{user.id} (#{user.name}) in #{message.thread_root_id.nil? ? 'root' : 'thread'} message #{message.id}"
      end

      Rails.logger.debug "Created mention for user #{user.id} (#{user.name}) in message #{message.id}"
    end

    mentions_created
  end

  # The "new_channel" event Api::V1::ChannelsController sends people it adds.
  # Never a DM here: nobody is added to one.
  def broadcast_new_channel_to(user, channel)
    NotificationBroadcaster.deliver(user: user, payload: {
      type: "new_channel",
      channel_id: channel.id,
      channel_name: channel.name,
      channel_kind: channel.kind,
      organization_id: channel.organization_id,
      created_at: channel.created_at.iso8601
    })
  end

  # Helper: Normalize username by removing @ prefix and whitespace
  def normalize_username(text)
    text.strip.gsub(/^@/, "").presence
  end
end
