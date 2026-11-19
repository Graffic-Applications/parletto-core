# Sends live poll counts to the members of the poll's channel who are still
# in its organization (removal from the organization keeps the channel
# memberships). Each member gets their own payload so it carries their
# current choice.
#
# Up to MessageNotificationService.inline_recipient_limit members that runs
# in the request, beyond it in PollFanoutJob (PCORE-501)
class PollBroadcastService
  def self.broadcast(poll)
    if recipients(poll).count > MessageNotificationService.inline_recipient_limit
      PollFanoutJob.perform_later(poll)
    else
      broadcast_now(poll)
    end
  end

  def self.recipients(poll)
    channel = poll.message.channel
    channel.broadcast_recipients.where(id: channel.channel_memberships.select(:user_id))
  end

  # The counts are the same for everyone, so they are built once and only
  # the member's own choice differs: what Poll#as_json_for gives each of them
  def self.broadcast_now(poll)
    message = poll.message
    shared = poll.as_json_for(nil)
    choices = poll.votes.to_h { |vote| [ vote.user_id, vote.poll_option_id ] }

    recipients(poll).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "poll_update",
        channel_id: message.channel_id,
        message_id: message.id,
        poll: shared.merge(my_option_id: choices[user.id])
      })
    end
  end
end
