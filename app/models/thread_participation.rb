class ThreadParticipation < ApplicationRecord
  belongs_to :user
  belongs_to :root_message, class_name: "Message"

  validates :user_id, presence: true
  validates :root_message_id, presence: true
end


