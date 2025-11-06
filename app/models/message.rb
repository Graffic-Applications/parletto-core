class Message < ApplicationRecord
  belongs_to :user
  belongs_to :channel
  belongs_to :thread_root, class_name: "Message", optional: true, counter_cache: :replies_count

  has_rich_text :content
  has_many :mentions, dependent: :destroy
  has_many :mentioned_users, through: :mentions, source: :user
  has_many :replies, class_name: "Message", foreign_key: :thread_root_id, dependent: :destroy
  has_many :thread_participations, foreign_key: :root_message_id, dependent: :destroy
  has_many :reactions, dependent: :destroy

  validate :content_presence_and_length

  def has_attachments?
    html = get_html_content
    return false if html.blank?

    # Check for Trix attachment figures - look for figure elements with data-trix-attachment attribute
    html.include?("data-trix-attachment") || html.match?(/<figure[^>]*data-trix-attachment/i)
  end

  def get_html_content
    # ActionText stores content in a separate table, but during assignment
    # we can access it via content.to_s or content.body.body
    # Try the simplest approach first

    return "" unless content

    # Method 1: Try to_s - this should work even if content.present? is false
    html = content.to_s.to_s rescue ""
    return html if html.present? && html.strip.length > 0

    # Method 2: If body exists, try to get the HTML from there
    begin
      if content.respond_to?(:body) && content.body
        if content.body.respond_to?(:body) && content.body.body.present?
          return content.body.body.to_s
        end
      end
    rescue
    end

    ""
  end

  def plain_text_length
    return 0 unless content.present?
    content.to_plain_text.length
  end

  scope :recent, -> { order(created_at: :desc) }

  after_create_commit :update_channel_last_message_at
  # Unread counts are now handled explicitly by MessageCreationService and ThreadReplyService
  # after_create_commit :increment_channel_unread_counts, if: -> { thread_root_id.nil? }
  after_create_commit :increment_thread_unread_counts, if: -> { thread_root_id.present? }

  def root?
    thread_root_id.nil?
  end

  def thread_root_or_self
    thread_root || self
  end

  def reactions_grouped_by_emoji
    grouped = reactions.includes(:user).group_by(&:emoji)
    grouped.map do |emoji, reaction_records|
      {
        emoji: emoji,
        count: reaction_records.count,
        users: reaction_records.map(&:user)
      }
    end
  end

  private


  def content_presence_and_length
    # Get HTML - this is the source of truth
    html = get_html_content

    # If we have no HTML at all, it's blank
    if html.blank? || html.strip.length == 0
      errors.add(:content, "can't be blank")
      return
    end

    # Check for attachments
    has_attachments = html.include?("data-trix-attachment")

    # Extract plain text from HTML
    plain_text = ""
    begin
      doc = Nokogiri::HTML::DocumentFragment.parse(html)
      plain_text = doc.text.to_s.strip
    rescue
      # If Nokogiri fails, try ActionText method
      begin
        plain_text = content.to_plain_text.to_s.strip if content.respond_to?(:to_plain_text)
      rescue
      end
    end

    # Content is valid if it has attachments OR has text
    unless has_attachments || plain_text.length > 0
      errors.add(:content, "can't be blank")
      return
    end

    # Validate length based on plain text only
    if plain_text.length > 1000
      errors.add(:content, "is too long (maximum is 1000 characters)")
    end
  end

  def update_channel_last_message_at
    channel.update_column(:last_message_at, created_at)
  end

  def increment_channel_unread_counts
    # Increment unread count for all channel memberships except the sender
    ChannelMembership.where(channel: channel)
                     .where.not(user: user)
                     .update_all("unread_count = unread_count + 1")
  end

  def increment_thread_unread_counts
    # Increment unread count for thread participants except the sender
    ThreadParticipation.where(root_message: thread_root)
                       .where.not(user: user)
                       .update_all("unread_count = unread_count + 1")
  end
end
