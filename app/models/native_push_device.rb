# The iOS or Android app on one device, opted in from Settings →
# Notifications inside the app. The token is what APNs (ios) or FCM
# (android) gave the app for this device; WebPushJob sends to it through
# NativePush, with the same rules as a browser's PushSubscription.
class NativePushDevice < ApplicationRecord
  PLATFORMS = %w[ios android].freeze

  belongs_to :user
  belongs_to :session, optional: true

  validates :platform, inclusion: { in: PLATFORMS }
  validates :token, presence: true, length: { maximum: 512 }, uniqueness: true,
    format: { with: /\A[\w:.\-]+\z/, message: "is not a device token" }

  # Upserts by token: a device that was registered by somebody else (a
  # shared phone) now belongs to the user registering it
  def self.register!(user:, session:, platform:, token:, user_agent:)
    device = find_or_initialize_by(token: token)
    device.update!(user: user, session: session, platform: platform,
      user_agent: user_agent.to_s.first(255).presence)
    device
  rescue ActiveRecord::RecordNotUnique
    retry
  end
end
