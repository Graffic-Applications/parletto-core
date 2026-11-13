# Who is connected right now, per organization (PCORE-201). Nothing touches
# the database: each open PresenceChannel subscription keeps an entry in
# Rails.cache, under one key per organization and user:
#
#   { subscription_id => [expires_at (epoch seconds), visible] }
#
# A user is online in an organization while any of their entries is live, so
# closing one of several tabs leaves them online. Subscriptions renew their
# entry every HEARTBEAT; one whose process died without unsubscribing simply
# expires after TTL.
#
# visible is whether the page is in the foreground (PCORE-413): the client
# reports document.visibilityState, so a PWA switched away from keeps its
# cable, and stays online for the others, but is no longer looking. Only a
# visible entry makes someone active?, which is what WebPushJob checks.
#
# Entries are kept for every user, but only users with presence_visible are
# ever reported online.
#
# The same stream carries custom statuses (PCORE-213), which are not tied to
# being online: they come from the users table and are sent to everyone.
#
# Guests (PCORE-262) see presence and statuses only of the people they share
# a channel or DM with, and only those people see theirs; see visible_users.
module Presence
  HEARTBEAT = 60.seconds
  # Survives one missed heartbeat
  TTL = 150.seconds

  class << self
    def stream(organization_id)
      "presence:organization:#{organization_id}"
    end

    # Adds or renews a subscription's entry. Returns true when the user has
    # just come online in the organization.
    def connect(organization_id, user_id, subscription_id, visible: true)
      update(organization_id, user_id) { |entries| entries[subscription_id] = [ TTL.from_now.to_i, visible ] }
    end

    # Drops a subscription's entry. Returns true when the user has just gone
    # offline in the organization.
    def disconnect(organization_id, user_id, subscription_id)
      update(organization_id, user_id) { |entries| entries.delete(subscription_id) }
    end

    def connected?(organization_id, user_id)
      live(Rails.cache.read(key(organization_id, user_id))).any?
    end

    # Whether the user has Parletto open in the foreground somewhere: a live
    # entry from a visible page
    def active?(organization_id, user_id)
      live(Rails.cache.read(key(organization_id, user_id))).any? { |_, (_, visible)| visible }
    end

    # The members of the organization whose presence and status +viewer+ may
    # see: a guest's channel mates, or for anyone else everyone but the guests
    # they share no channel or DM with
    def visible_users(organization, viewer)
      mates = viewer.channel_mates_in(organization)
      return mates if viewer.guest_of?(organization)

      guests = organization.organization_memberships.guests.select(:user_id)
      organization.users.where.not(id: guests).or(mates)
    end

    # Whether +viewer+ may see +user_id+'s presence and status. Skips the
    # channel query when neither of them is a guest.
    def visible_to?(organization, viewer, user_id)
      return true if user_id == viewer.id
      return true unless organization.organization_memberships.guests.exists?(user_id: [ viewer.id, user_id ])

      viewer.channel_mates_in(organization).exists?(id: user_id)
    end

    # The visible members of the organization who are connected, among those
    # +viewer+ may see when given
    def online_user_ids(organization, viewer = nil)
      users = viewer ? visible_users(organization, viewer) : organization.users
      user_ids = users.active.where(presence_visible: true).pluck(:id)
      keys = user_ids.index_by { |id| key(organization.id, id) }
      return [] if keys.empty?

      Rails.cache.read_multi(*keys.keys).filter_map { |k, entries| keys[k] if live(entries).any? }
    end

    def broadcast(organization_id, user, online)
      announce(organization_id, user.id, online) if user.presence_visible?
    end

    # Shows or hides a connected user at once when they change presence_visible
    def visibility_changed(user)
      user.organization_memberships.pluck(:organization_id).each do |organization_id|
        announce(organization_id, user.id, user.presence_visible?) if connected?(organization_id, user.id)
      end
    end

    # { user_id => User#custom_status } for the members who have one, among
    # those +viewer+ may see when given
    def statuses(organization, viewer = nil)
      users = viewer ? visible_users(organization, viewer) : organization.users
      users.active
        .where("users.status_emoji IS NOT NULL OR users.status_text IS NOT NULL")
        .where("users.status_expires_at IS NULL OR users.status_expires_at > ?", Time.current)
        .each_with_object({}) { |user, statuses| statuses[user.id] = user.custom_status }
    end

    # Tells every organization of the user about a new or cleared status
    def status_changed(user)
      user.organization_memberships.pluck(:organization_id).each do |organization_id|
        ActionCable.server.broadcast(stream(organization_id), { type: "status", user_id: user.id, status: user.custom_status })
      end
    end

    private

    def announce(organization_id, user_id, online)
      ActionCable.server.broadcast(stream(organization_id), { type: "presence", user_id: user_id, online: online })
    end

    def key(organization_id, user_id)
      "presence/#{organization_id}/#{user_id}"
    end

    def live(entries)
      now = Time.current.to_i
      # A bare expires_at was written before PCORE-413 by a page counted visible
      (entries || {})
        .transform_values { |entry| entry.is_a?(Array) ? entry : [ entry, true ] }
        .select { |_, (expires_at, _)| expires_at > now }
    end

    # Read-modify-write without a lock: two tabs of one user subscribing at
    # the same instant can lose an entry, which its next heartbeat restores
    def update(organization_id, user_id)
      cache_key = key(organization_id, user_id)
      before = live(Rails.cache.read(cache_key))
      after = before.dup
      yield after

      if after.empty?
        Rails.cache.delete(cache_key)
      else
        Rails.cache.write(cache_key, after, expires_in: TTL)
      end

      before.empty? != after.empty?
    end
  end
end
