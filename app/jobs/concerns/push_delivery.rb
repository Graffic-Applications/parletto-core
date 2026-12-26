# Sending one notification to all of a user's devices, for WebPushJob and
# OrganizationInvitationPushJob: Web Push to each browser subscription and
# a native push (NativePush) to each iOS and Android app, through the
# +native+ session of NativePush.session.
#
# Only devices still signed in: a subscription or native device whose
# session is gone or expired is deleted instead. One a push service or
# APNs/FCM no longer knows is deleted too. Failures are logged and never
# raise, so one bad device doesn't stop the rest.
module PushDelivery
  extend ActiveSupport::Concern

  private

  # +payload+: { title, body, tag, url }, as public/service-worker.js shows it.
  # Every push also carries the user's unread total as +badge+, for the app
  # icon: the iOS badge, and an installed web app's navigator.setAppBadge.
  def deliver_to_user(native, user, platforms, payload)
    subscriptions = user.push_subscriptions.includes(:session).to_a
    devices = user.native_push_devices.where(platform: platforms).includes(:session).to_a
    return if subscriptions.empty? && devices.empty?

    payload = payload.merge(badge: user.unread_counts_for_organizations.values.sum)
    subscriptions.each do |subscription|
      if signed_in?(subscription)
        deliver(subscription, payload)
      else
        Rails.logger.info("#{self.class.name}: deleted subscription #{subscription.id}, its session is gone or expired")
        subscription.delete
      end
    end
    deliver_native(native, devices, payload)
  end

  def signed_in?(device)
    device.session.present? && !device.session.expired?
  end

  def deliver_native(native, devices, payload)
    devices.each do |device|
      unless signed_in?(device)
        Rails.logger.info("#{self.class.name}: deleted native push device #{device.id}, its session is gone or expired")
        next device.delete
      end

      case native.deliver(device, payload)
      when :delivered
        device.update_column(:last_used_at, Time.current)
      when :gone
        Rails.logger.info("#{self.class.name}: deleted native push device #{device.id}, #{device.platform} no longer knows its token")
        device.delete
      end
    rescue StandardError => e
      Rails.logger.warn("#{self.class.name}: native push to device #{device.id} failed: #{e.class}: #{e.message}")
    end
  end

  def deliver(subscription, payload)
    case WebPush.deliver(subscription, payload)
    when :delivered
      subscription.update_column(:last_used_at, Time.current)
    when :gone
      subscription.delete
    end
  rescue StandardError => e
    Rails.logger.warn("#{self.class.name}: push to subscription #{subscription.id} failed: #{e.class}: #{e.message}")
  end
end
