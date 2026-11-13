class ThreadParticipation < ApplicationRecord
  belongs_to :user
  belongs_to :root_message, class_name: "Message"

  validates :user_id, presence: true
  validates :root_message_id, presence: true

  # Whether the user muted each root message's thread, in one query
  # (PCORE-416): root id => muted. A root the user isn't in is left out.
  def self.muted_by_root(user:, messages:)
    root_ids = messages.select { |message| message.thread_root_id.nil? }.map(&:id)
    return {} if user.nil? || root_ids.empty?

    where(user: user, root_message_id: root_ids).pluck(:root_message_id, :muted).to_h
  end
end
