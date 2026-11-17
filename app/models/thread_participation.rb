class ThreadParticipation < ApplicationRecord
  belongs_to :user
  belongs_to :root_message, class_name: "Message"

  validates :user_id, presence: true
  validates :root_message_id, presence: true

  # The user's state in each root message's thread, in one query:
  # root id => [muted, unread_count]. A root the user isn't in is left out.
  def self.state_by_root(user:, messages:)
    root_ids = messages.select { |message| message.thread_root_id.nil? }.map(&:id)
    return {} if user.nil? || root_ids.empty?

    where(user: user, root_message_id: root_ids).pluck(:root_message_id, :muted, :unread_count)
      .to_h { |root_id, muted, unread_count| [ root_id, [ muted, unread_count ] ] }
  end
end
