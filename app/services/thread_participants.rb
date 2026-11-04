# Who a thread reply is for (PCORE-300, PCORE-304): the people who wrote in
# the thread before it, the root's author and the authors of earlier replies
# still there. Apps aren't anyone. A ThreadParticipation alone doesn't make
# someone a participant: ThreadReplyService gives every channel member one
# for the unread badge, and opening or unmuting a thread creates one too.
#
# WebPushJob pushes to `ids` and ThreadReplyService sends "thread_reply" to
# the same people, so the push and in-app audiences stay the same.
module ThreadParticipants
  module_function

  # The root's author and the authors of replies older than this one that
  # aren't deleted. Empty for a message that isn't a reply.
  def author_ids(message)
    return Set.new unless message.thread_root_id

    Message.where(id: message.thread_root_id)
      .or(Message.where(thread_root_id: message.thread_root_id, id: ...message.id).not_deleted)
      .where(app_name: [ nil, "" ])
      .distinct.pluck(:user_id).to_set
  end

  # author_ids less those who muted the thread
  def ids(message)
    authors = author_ids(message)
    return authors if authors.empty?

    muted = ThreadParticipation.where(root_message_id: message.thread_root_id, muted: true).pluck(:user_id)
    authors - muted
  end
end
