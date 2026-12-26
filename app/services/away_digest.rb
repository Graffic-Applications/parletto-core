# The away email: "New messages in <org>: 2 DMs, 1 mention", for
# the people who missed DMs and mentions with Parletto closed and no push to
# tell them, as Slack does. AwayDigestJob runs it every 15 minutes.
#
# Someone gets one when, in an organization:
#
# - they are a person (not a bot) with the account still there, the
#   Settings → Notifications option on (users.away_digest_enabled) and
#   notifications not paused, by hand (here) or by their notification
#   schedule (User#notifications_paused_until_active, in AwayDigestJob), so
#   the email waits for the window to open
# - they are away: no request and no open tab, visible or hidden, for
#   away_minutes (users.last_active_at, User#touch_last_active!)
# - that organization has not emailed them in the last digest_hours
# - no push reached any of their devices since they went away (in the last
#   digest_hours at most): a Web Push or native push that was delivered
#   already told them
# - something is unread that they went away from: a message in a DM
#   on "All messages" (WebPushJob's rule for DMs), or a Mention (an @name, a
#   user group, @channel/@here or one of their keywords) after the read
#   point, by the rule of the sidebar's mention badge
#   (User.unread_mention_counts). Plain channel messages never count.
#   Only messages at least away_minutes old and newer than the last time
#   they were here, the last email and digest_hours ago, whichever is latest.
#
# Candidates come from one query per organization; only those get their
# items read.
module AwayDigest
  MAX_ITEMS = 10

  Item = Struct.new(:message, :kind, keyword_init: true)
  Digest = Struct.new(:membership, :items, :dm_count, :mention_count, keyword_init: true) do
    def user = membership.user
    def organization = membership.organization

    # Up to MAX_ITEMS, newest last, grouped by conversation in the order its
    # newest item came in
    def groups
      items.group_by { |item| item.message.channel }
        .sort_by { |_, group| -group.map { |item| item.message.created_at }.max.to_f }
    end
  end

  class << self
    def away_window = Rails.configuration.x.away_minutes.minutes
    def digest_window = Rails.configuration.x.digest_hours.hours

    # The organization's memberships due an email, users preloaded
    def candidates(organization, now: Time.current)
      away_before = now - away_window
      since = now - digest_window

      organization.organization_memberships.joins(:user).includes(:user, :organization)
        .merge(User.active)
        .where(users: { bot: false, away_digest_enabled: true })
        .where("users.last_active_at IS NULL OR users.last_active_at < ?", away_before)
        .where("users.notifications_paused_until IS NULL OR users.notifications_paused_until <= ?", now)
        .where("organization_memberships.away_digest_sent_at IS NULL OR organization_memberships.away_digest_sent_at < ?", since)
        .where.not(*pushed_since_away("push_subscriptions", since))
        .where.not(*pushed_since_away("native_push_devices", since))
        .where(<<~SQL, organization_id: organization.id, dm: Channel.kinds[:dm], since: since, away_before: away_before)
          EXISTS (
            SELECT 1 FROM channel_memberships
            JOIN channels ON channels.id = channel_memberships.channel_id
            WHERE channel_memberships.user_id = organization_memberships.user_id
              AND channels.organization_id = :organization_id AND channels.kind = :dm
              AND channels.deleted_at IS NULL AND channels.archived_at IS NULL
              AND channel_memberships.unread_count > 0 AND channel_memberships.notification_level = 'all'
              AND channels.last_message_at > :since
          ) OR EXISTS (
            SELECT 1 FROM mentions
            JOIN messages ON messages.id = mentions.message_id
            JOIN channels ON channels.id = messages.channel_id
            WHERE mentions.user_id = organization_memberships.user_id
              AND mentions.created_at > :since AND mentions.created_at <= :away_before
              AND channels.organization_id = :organization_id
          )
        SQL
    end

    # The email for +membership+, or nil when nothing qualifies after all
    # (the candidate query only looks at the counters)
    def build(membership, now: Time.current)
      user = membership.user
      away_before = now - away_window
      after = [ now - digest_window, user.last_active_at, membership.away_digest_sent_at ].compact.max

      dms = dm_messages(user, membership.organization_id, after, away_before)
      dm_ids = dms.ids
      mentions = mention_messages(user, membership.organization_id, after, away_before).where.not(id: dm_ids)
      dm_count = dm_ids.size
      mention_count = mentions.count
      return nil if dm_count.zero? && mention_count.zero?

      newest = Message.where(id: dm_ids).or(Message.where(id: mentions.select(:id)))
        .order(created_at: :desc, id: :desc).limit(MAX_ITEMS)
        .includes(:channel, :user).to_a.reverse
      dm_set = dm_ids.to_set
      items = newest.map { |message| Item.new(message: message, kind: dm_set.include?(message.id) ? :dm : :mention) }
      Digest.new(membership: membership, items: items, dm_count: dm_count, mention_count: mention_count)
    end

    # Stamps the membership as emailed unless another run got there first.
    # Before sending, so a failing mail server can't make it email again
    # every 15 minutes.
    def claim(membership, now: Time.current)
      OrganizationMembership.where(id: membership.id, away_digest_sent_at: membership.away_digest_sent_at)
        .update_all(away_digest_sent_at: now) == 1
    end

    def subject(digest)
      counts = []
      counts << "#{digest.dm_count} #{"DM".pluralize(digest.dm_count)}" if digest.dm_count.positive?
      counts << "#{digest.mention_count} #{"mention".pluralize(digest.mention_count)}" if digest.mention_count.positive?
      "New messages in #{digest.organization.name}: #{counts.join(", ")}"
    end

    private

    # A device of the user that a push was delivered to since they went away
    def pushed_since_away(table, since)
      [ <<~SQL, { since: since } ]
        EXISTS (
          SELECT 1 FROM #{table}
          WHERE #{table}.user_id = organization_memberships.user_id
            AND #{table}.last_used_at > :since
            AND (users.last_active_at IS NULL OR #{table}.last_used_at > users.last_active_at)
        )
      SQL
    end

    # Unread messages from others in their DMs on "All messages"
    def dm_messages(user, organization_id, after, away_before)
      Message.not_deleted.in_channel_timeline
        .joins(:channel).merge(Channel.active.direct_messages).where(channels: { organization_id: organization_id })
        .joins("JOIN channel_memberships ON channel_memberships.channel_id = messages.channel_id")
        .where(channel_memberships: { user_id: user.id, notification_level: "all" })
        .where("channel_memberships.last_read_at IS NULL OR messages.created_at > channel_memberships.last_read_at")
        .where.not(user_id: user.id)
        .where.not(user_id: blocked_senders(user, organization_id))
        .where("messages.created_at > ? AND messages.created_at <= ?", after, away_before)
    end

    # Who they blocked, whose DMs aren't delivered to them, except the
    # organization's owners (UserBlock)
    def blocked_senders(user, organization_id)
      user.user_blocks.where.not(blocked_id: OrganizationMembership.owners.where(organization_id: organization_id).select(:user_id))
        .select(:blocked_id)
    end

    # The messages mentioning them that the mention badge counts unread, but
    # not in a channel on "Nothing" (outside threads): after the channel's
    # read point, and a reply only in its thread also after
    # the read point of a thread they follow and haven't muted
    def mention_messages(user, organization_id, after, away_before)
      Message.not_deleted
        # A mention is made once its message is saved, so this stays on the
        # mentions index's recent end
        .where(id: user.mentions.where("mentions.created_at > ?", after).select(:message_id))
        .joins(:channel).merge(Channel.active).where(channels: { organization_id: organization_id })
        .joins("JOIN channel_memberships ON channel_memberships.channel_id = messages.channel_id")
        .where(channel_memberships: { user_id: user.id })
        .where("channel_memberships.last_read_at IS NULL OR messages.created_at > channel_memberships.last_read_at")
        # A channel on "Nothing" notifies of no mention, but a thread they follow still does
        .where("channel_memberships.notification_level <> 'nothing' OR (messages.thread_root_id IS NOT NULL AND messages.also_in_channel = FALSE)")
        .joins(ActiveRecord::Base.sanitize_sql_array([ <<~SQL, user.id ]))
          LEFT JOIN thread_participations ON thread_participations.root_message_id = messages.thread_root_id
            AND thread_participations.user_id = ?
        SQL
        .where(<<~SQL)
          messages.thread_root_id IS NULL OR messages.also_in_channel = TRUE
            OR (thread_participations.id IS NOT NULL AND thread_participations.muted = FALSE
              AND (thread_participations.last_read_at IS NULL OR messages.created_at > thread_participations.last_read_at))
        SQL
        .where("messages.created_at > ? AND messages.created_at <= ?", after, away_before)
    end
  end
end
