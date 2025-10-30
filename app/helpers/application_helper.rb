module ApplicationHelper
  def thread_unread_count(root_message)
    return 0 unless current_user
    tp = ThreadParticipation.find_by(user: current_user, root_message_id: root_message.id)
    tp&.unread_count.to_i
  end
end
