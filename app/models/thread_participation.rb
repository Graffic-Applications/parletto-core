class ThreadParticipation < ApplicationRecord
  belongs_to :user
  belongs_to :root_message, class_name: "Message"

  validates :user_id, presence: true
  validates :root_message_id, presence: true

  # Who follows the thread of +root_id+ by hand (following true) and who
  # unfollowed it (false), PCORE-858; the others follow it by writing or
  # being mentioned in it (Message.involving)
  def self.following_by_hand(root_id)
    by_hand = where(root_message_id: root_id).where.not(following: nil).pluck(:user_id, :following)
    { true => Set.new, false => Set.new }.tap do |sets|
      by_hand.each { |user_id, following| sets[following] << user_id }
    end
  end

  # Replying to the thread, or being mentioned in it, follows it again
  # after an unfollow
  def self.follow_again(root_id, user_ids)
    where(root_message_id: root_id, user_id: user_ids.to_a, following: false).update_all(following: nil)
  end

  # The user's state in each root message's thread, in one query:
  # root id => [muted, unread_count]. A root the user isn't in is left out.
  def self.state_by_root(user:, messages:)
    root_ids = messages.select { |message| message.thread_root_id.nil? }.map(&:id)
    return {} if user.nil? || root_ids.empty?

    where(user: user, root_message_id: root_ids).pluck(:root_message_id, :muted, :unread_count)
      .to_h { |root_id, muted, unread_count| [ root_id, [ muted, unread_count ] ] }
  end
end
