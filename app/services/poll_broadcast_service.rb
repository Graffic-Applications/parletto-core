# Sends live poll counts to the members of the poll's channel.
# Each member gets their own payload so it carries their current choice.
class PollBroadcastService
  def self.broadcast(poll)
    message = poll.message

    message.channel.users.find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "poll_update",
        channel_id: message.channel_id,
        message_id: message.id,
        poll: poll.as_json_for(user)
      })
    end
  end
end
