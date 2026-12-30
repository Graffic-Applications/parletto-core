# A conversation's last message as the phone's DMs tab shows it under the
# name, as Slack mobile's DMs (PCORE-880): who wrote it, a line of its plain
# text and what it is when it has no text (a photo, a voice clip, a poll).
# Only messages people wrote, deleted ones and thread-only replies left out.
class LastMessagePreview
  MAX_LENGTH = 120

  # { channel_id => preview } for the channels' last messages, in four
  # queries however many channels: the latest ids, their rich texts,
  # authors and polls. A channel with no message isn't in it.
  def self.for_channels(channel_ids)
    return {} if channel_ids.empty?

    latest_ids = Message.written.not_deleted.in_channel_timeline
      .where(channel_id: channel_ids)
      .group(:channel_id)
      .select("MAX(messages.id)")
    Message.where(id: latest_ids).with_rich_text_content.includes(:user, :poll)
      .to_h { |message| [ message.channel_id, new(message).as_json ] }
  end

  # For one message that was just posted, as the live event carries it
  def self.for_message(message)
    return nil if message.system? || message.deleted?
    return nil unless message.thread_root_id.nil? || message.also_in_channel

    new(message).as_json
  end

  def initialize(message)
    @message = message
  end

  def as_json(*)
    {
      id: message.id,
      # nil for an app message, which is nobody's own
      user_id: message.author&.id,
      preview: preview,
      created_at: message.created_at.iso8601,
      kind: kind
    }
  end

  private

  attr_reader :message

  def html
    @html ||= message.content.body&.to_html.to_s
  end

  # Mentions as "@Name", attached files left out: kind says what they are
  def preview
    text = if message.poll
      message.poll.question
    else
      Message.plain_text_for(html, files: false)
    end
    text.to_s.squish.truncate(MAX_LENGTH)
  end

  def kind
    return "poll" if message.poll

    content_types = attachment_content_types
    if content_types.empty?
      message.forward? && preview.empty? ? "forward" : "text"
    elsif content_types.all? { |type| type.start_with?("image/") }
      "photo"
    elsif content_types.all? { |type| type.start_with?("video/") }
      "video"
    elsif content_types.all? { |type| type.start_with?("audio/") }
      "voice_clip"
    else
      "file"
    end
  end

  # The files in it, from the stored body: no blob is loaded
  def attachment_content_types
    return [] if html.blank?

    Nokogiri::HTML::DocumentFragment.parse(html).css(ActionText::Attachment.tag_name)
      .map { |node| node["content-type"].to_s }
      .reject { |type| type.blank? || type == "text/x-mention" }
  end
end
