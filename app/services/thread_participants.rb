# Who a thread reply is for: the thread's followers as of it, as in Slack,
# where following a thread means getting its reply notifications
# (PCORE-487). Those are the people who wrote, or are mentioned in (an
# @name, @channel/@here, a group or a keyword), the root or a reply up to
# this one that isn't deleted: Message.follower_ids, without the replies
# after this one, so a later reply doesn't change who this one reaches.
# Apps aren't anyone: the person behind an app's message (its webhook's
# creator) follows the thread by it, but isn't notified for it. A
# ThreadParticipation alone doesn't make someone a follower:
# ThreadReplyService gives every channel member one for the unread badge,
# and opening or unmuting a thread creates one too. Its `following` does:
# true follows the thread by hand, false unfollowed it (PCORE-858).
#
# WebPushJob pushes to `ids` and ThreadReplyService sends "thread_reply" to
# the same people (`followers(reply).audience` less the muted ones), so the
# push and in-app audiences stay the same.
module ThreadParticipants
  module_function

  # +ids+: who follows the thread as of +message+ (those whose parent shows
  # "M new"); +audience+: those of them it notifies. Both empty for a
  # message that isn't a reply.
  Followers = Data.define(:ids, :audience)

  # Three queries
  def followers(message)
    return Followers.new(ids: Set.new, audience: Set.new) unless message.thread_root_id

    thread = Message.following_thread(message.thread_root_id, through: message.id)
    authors = thread.distinct.pluck(:user_id, :app_name)
    mentioned = Mention.where(message_id: thread.select(:id)).distinct.pluck(:user_id).to_set
    by_hand = ThreadParticipation.following_by_hand(message.thread_root_id)
    Followers.new(
      ids: ((authors.filter_map(&:first).to_set | mentioned | by_hand[true]) - by_hand[false]),
      audience: ((authors.filter_map { |user_id, app_name| user_id if app_name.blank? }.to_set | mentioned |
        by_hand[true]) - by_hand[false])
    )
  end

  # The audience less those who muted the thread
  def ids(message)
    audience = followers(message).audience
    return audience if audience.empty?

    muted = ThreadParticipation.where(root_message_id: message.thread_root_id, muted: true).pluck(:user_id)
    audience - muted
  end
end
