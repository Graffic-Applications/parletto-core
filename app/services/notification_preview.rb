# The body of a notification for someone who turned off "Include a preview of
# the message in each notification" (User#notification_previews, PCORE-976):
# who wrote and where, never what. useBrowserNotifications.ts words the
# in-app ones the same way.
module NotificationPreview
  module_function

  # Merged into the user's in-app notification (a new message, a mention, a
  # thread reply) after the fields every recipient gets: no message_preview
  # for them, and preview_hidden so the browser notification uses
  # hidden_body's wording. The message itself, for the message list, stays.
  def fields_for(user)
    user.notification_previews ? {} : { message_preview: nil, preview_hidden: true }
  end

  # "New message from Ana in #design", "New reply from Ana in #design", or
  # in a DM "New message from Ana"
  def hidden_body(sender:, channel:, reply: false)
    sender = sender.presence || "Someone"
    text = "New #{reply ? 'reply' : 'message'} from #{sender}"
    channel.dm? ? text : "#{text} in ##{channel.name}"
  end

  # "New comment from Ana on Roadmap"
  def hidden_comment_body(sender:, document_title:)
    "New comment from #{sender.presence || 'Someone'} on #{document_title}"
  end
end
