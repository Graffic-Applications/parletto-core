# What someone typed into "Send feedback", with the page they were on, the
# app version and their browser. Server admins read it in Settings → Server
# health and with bin/rails parletto:feedback:list; nothing else happens to it.
class FeedbackItem < ApplicationRecord
  BODY_LENGTH = 2..4000

  belongs_to :user
  belongs_to :organization, optional: true

  validates :body, presence: true, length: { in: BODY_LENGTH }

  # The context comes from the client, so cut it to the columns' size
  normalizes :page_url, with: ->(value) { value.to_s.strip.first(2048).presence }
  normalizes :app_version, :revision, :user_agent, with: ->(value) { value.to_s.strip.first(255).presence }
  normalizes :body, with: ->(value) { value.to_s.strip }

  scope :newest_first, -> { order(created_at: :desc, id: :desc) }
end
