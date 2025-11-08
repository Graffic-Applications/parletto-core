class Message < ApplicationRecord
  include UnreadTracker
  include ApplicationConstants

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
    # Also check for ActionText attachment tags (ActionText converts Trix attachments to action-text-attachment tags)
    html.include?("data-trix-attachment") || 
      html.match?(/<figure[^>]*data-trix-attachment/i) ||
      html.include?("action-text-attachment") ||
      html.match?(/<action-text-attachment/i)
  end

  def get_html_content
    # ActionText stores content in a separate table, but during assignment
    # we can access it via content.to_s or content.body.body
    # Try the simplest approach first

    Rails.logger.info "[MESSAGE_VALIDATION] get_html_content - content present?: #{content.present?}, content class: #{content.class}"

    return "" unless content

    # Method 1: Try to_s - this should work even if content.present? is false
    html = content.to_s.to_s rescue ""
    Rails.logger.info "[MESSAGE_VALIDATION] Method 1 (to_s) - html present?: #{html.present?}, html length: #{html&.length || 0}"
    return html if html.present? && html.strip.length > 0

    # Method 2: If body exists, try to get the HTML from there
    begin
      if content.respond_to?(:body) && content.body
        if content.body.respond_to?(:body) && content.body.body.present?
          html = content.body.body.to_s
          Rails.logger.info "[MESSAGE_VALIDATION] Method 2 (body.body) - html present?: #{html.present?}, html length: #{html&.length || 0}"
          return html
        end
      end
    rescue => e
      Rails.logger.error "[MESSAGE_VALIDATION] Error in Method 2: #{e.message}"
    end

    Rails.logger.warn "[MESSAGE_VALIDATION] get_html_content returning empty string"
    ""
  end

  def plain_text_length
    return 0 unless content.present?
    content.to_plain_text.length
  end

  scope :recent, -> { order(created_at: :desc) }

  after_create_commit :update_channel_last_message_at
  # Unread counts are automatically handled by UnreadTracker concern via after_create callbacks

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
    html = get_html_content
    Rails.logger.info "[MESSAGE_VALIDATION] content_presence_and_length - html present?: #{html.present?}, html length: #{html&.length || 0}"
    Rails.logger.info "[MESSAGE_VALIDATION] html preview (first 500 chars): #{html&.first(500)}"

    return if validate_html_presence(html)

    # Check for both Trix attachments (data-trix-attachment) and ActionText attachments (action-text-attachment)
    # ActionText converts Trix attachments to action-text-attachment tags when processing
    has_attachments = html.include?("data-trix-attachment") || 
                      html.include?("action-text-attachment") ||
                      html.match?(/<figure[^>]*data-trix-attachment/i) ||
                      html.match?(/<action-text-attachment/i)
    Rails.logger.info "[MESSAGE_VALIDATION] has_attachments: #{has_attachments}"
    Rails.logger.info "[MESSAGE_VALIDATION] html includes 'data-trix-attachment': #{html.include?('data-trix-attachment')}"
    Rails.logger.info "[MESSAGE_VALIDATION] html includes 'action-text-attachment': #{html.include?('action-text-attachment')}"
    Rails.logger.info "[MESSAGE_VALIDATION] html includes 'figure': #{html.include?('figure')}"
    
    plain_text = extract_plain_text(html)
    Rails.logger.info "[MESSAGE_VALIDATION] plain_text length: #{plain_text.length}, plain_text: #{plain_text.first(100)}"

    return if validate_content_not_blank(has_attachments, plain_text)

    validate_content_length(plain_text)
  end

  def validate_html_presence(html)
    if html.blank? || html.strip.empty?
      errors.add(:content, "can't be blank")
      true
    else
      false
    end
  end

  def extract_plain_text(html)
    extract_plain_text_from_nokogiri(html) || extract_plain_text_from_action_text || ""
  end

  def extract_plain_text_from_nokogiri(html)
    doc = Nokogiri::HTML::DocumentFragment.parse(html)
    doc.text.to_s.strip
  rescue StandardError
    nil
  end

  def extract_plain_text_from_action_text
    return nil unless content.respond_to?(:to_plain_text)

    content.to_plain_text.to_s.strip
  rescue StandardError
    nil
  end

  def validate_content_not_blank(has_attachments, plain_text)
    return false if has_attachments || plain_text.length > 0

    errors.add(:content, "can't be blank")
    true
  end

  def validate_content_length(plain_text)
    return if plain_text.length <= ApplicationConstants::MAX_MESSAGE_LENGTH

    errors.add(:content, "is too long (maximum is #{ApplicationConstants::MAX_MESSAGE_LENGTH} characters)")
  end

  def update_channel_last_message_at
    channel.update_column(:last_message_at, created_at)
  end
end
