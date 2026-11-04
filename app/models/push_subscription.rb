# A browser's Web Push subscription (PCORE-285), made from Settings →
# Notifications. The endpoint is the browser vendor's push service URL and
# identifies the device; p256dh and auth are the keys a payload is encrypted
# with. WebPushJob sends to it (PCORE-286).
class PushSubscription < ApplicationRecord
  belongs_to :user
  belongs_to :session, optional: true

  validates :endpoint, presence: true, length: { maximum: 2048 }, uniqueness: true,
    format: { with: %r{\Ahttps://\S+\z}, message: "must be an https URL" }
  validates :p256dh, :auth, presence: true, length: { maximum: 255 }

  # Upserts by endpoint: a device that was subscribed by somebody else (a
  # shared computer) now belongs to the user subscribing it
  def self.subscribe!(user:, session:, endpoint:, p256dh:, auth:, user_agent:)
    subscription = find_or_initialize_by(endpoint: endpoint)
    subscription.update!(user: user, session: session, p256dh: p256dh, auth: auth,
      user_agent: user_agent.to_s.first(255).presence)
    subscription
  rescue ActiveRecord::RecordNotUnique
    retry
  end
end
