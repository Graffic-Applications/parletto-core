# Sends live poll counts to the members of the poll's channel who are still
# in its organization (removal from the organization keeps the channel
# memberships). Each member gets their own payload so it carries their
# current choice.
class PollBroadcastService
  def self.broadcast(poll)
    message = poll.message
    channel = message.channel

    channel.broadcast_recipients.where(id: channel.channel_memberships.select(:user_id)).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "poll_update",
        channel_id: message.channel_id,
        message_id: message.id,
        poll: poll.as_json_for(user)
      })
    end
  end
end
