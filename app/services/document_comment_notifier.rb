# Who hears of a new comment on a channel document (DocumentComment), as
# with a thread reply: the document's creator and last editor, everyone who
# wrote in its thread, and every channel member it mentions ("@Full Name"),
# never its author. Each gets a "document_comment_notification" in their
# open tabs (a toast, or a browser notification while the tab is hidden, as
# for "thread_reply") and a push (DocumentCommentPushJob).
#
# Only the channel's members, and only people: not bots, not anyone who has
# left the organization. A member whose channel is set to "Nothing" hears
# only of a comment that mentions them.
class DocumentCommentNotifier
  PREVIEW_LENGTH = 140

  def self.notify(comment)
    new(comment).notify
  end

  def initialize(comment)
    @comment = comment
    @thread = comment.thread
    @document = @thread.channel_document
    @channel = @document.channel
  end

  def notify
    recipients = recipient_ids
    return [] if recipients.empty?

    users = @channel.organization.users.active.where(id: recipients, bot: false).to_a
    users.each do |user|
      NotificationBroadcaster.deliver(user: user, payload: payload(user, mentioned: mentioned_ids.include?(user.id)))
    end
    DocumentCommentPushJob.enqueue_for(@comment, users.map(&:id), mentioned_ids.to_a & users.map(&:id))
    users
  end

  # The channel members it mentions: "@Full Name", longest names first so
  # "@Ann Lee" isn't also "@Ann"
  def mentioned_ids
    @mentioned_ids ||= begin
      body = @comment.body
      if body.include?("@")
        names = @channel.users.where(bot: false).where.not(id: @comment.author_id).pluck(:id, :name)
        remaining = body.dup
        names.sort_by { |_, name| -name.to_s.length }.filter_map do |id, name|
          next if name.blank?

          pattern = /(?<![\w@])@#{Regexp.escape(name)}(?![\w])/i
          next unless remaining.match?(pattern)

          remaining = remaining.gsub(pattern, " ")
          id
        end.to_set
      else
        Set.new
      end
    end
  end

  private

  def recipient_ids
    candidates = [ @document.created_by_id, @document.last_edited_by_id, *@thread.participant_ids ].compact.to_set
    candidates |= mentioned_ids
    candidates.delete(@comment.author_id)
    return [] if candidates.empty?

    levels = @channel.channel_memberships.where(user_id: candidates.to_a).pluck(:user_id, :notification_level).to_h
    candidates.select { |id| levels.key?(id) && (levels[id] != "nothing" || mentioned_ids.include?(id)) }
  end

  # Without the comment's text for someone who turned previews off
  # (NotificationPreview)
  def payload(user, mentioned:)
    fields = {
      type: "document_comment_notification",
      organization_id: @channel.organization_id,
      channel_id: @channel.id,
      channel_name: @channel.name,
      document_id: @document.id,
      document_title: @document.title,
      thread_id: @thread.id,
      comment_id: @comment.id,
      kind: @thread.comments.first&.id == @comment.id ? "created" : "replied",
      sender_name: @comment.author&.name,
      preview: @comment.body.squish.truncate(PREVIEW_LENGTH),
      is_mention: mentioned
    }
    user.notification_previews ? fields : fields.except(:preview).merge(preview_hidden: true)
  end
end
