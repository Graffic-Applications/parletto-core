# Tells every tab and device of a user that they have read a channel, a
# thread or a whole organization, so the notifications about what they read
# go away there, however they got to it: not only a tapped notification, but
# opening the channel from the sidebar, scrolling down to the message, or
# reading it on another device (PCORE-617).
#
# The payload is { type: "notifications_read", organization_id, channel_id,
# root_message_id, up_to_message_id }: a channel read leaves out
# root_message_id, a thread read has both, "Mark all read" has neither. The
# client (notificationDismissal.ts) closes the in-page, Web Push and native
# notifications whose message link is in that scope, but only those for a
# message up to up_to_message_id, the newest message there was when it was
# read: one that came after still needs reading.
#
# Only to the open pages and apps: a device with neither gets nothing, as a
# Web Push has to show a notification of its own.
class NotificationDismissal
  def self.channel_read(user, channel)
    deliver(user, organization_id: channel.organization_id, channel_id: channel.id)
  end

  def self.thread_read(user, root_message)
    deliver(user, organization_id: root_message.channel.organization_id,
      channel_id: root_message.channel_id, root_message_id: root_message.id)
  end

  def self.organization_read(user, organization)
    deliver(user, organization_id: organization.id)
  end

  def self.deliver(user, **scope)
    return if user.bot?

    NotificationBroadcaster.deliver(user: user, payload: {
      type: "notifications_read", **scope, up_to_message_id: Message.maximum(:id).to_i
    })
  end
  private_class_method :deliver
end
