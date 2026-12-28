# "Download my data", any member's JSON export of their own data
# (Settings → About Me). Unlike the owner export (OrganizationExport) it holds
# only what the user wrote or owns: their profile and notification
# preferences, and per organization the channels and DMs they can still read,
# their own messages there, and their saved items and reminders.
#
# Nobody else's messages, emails or profiles are in it. A DM is labelled with
# the other members' display names, people the user already sees in that DM,
# so a guest learns nothing new. Saved items and reminders point at a message
# by id without its text, since it is often someone else's. Attachments are
# listed by filename only.
#
# The JSON is built in chunks (each yields a String) and messages are read in
# batches, so a large account never sits in memory whole. Iterate it as a
# Rack body.
class UserDataExport
  include Enumerable

  BATCH_SIZE = 500

  def initialize(user:)
    @user = user
  end

  def filename
    "parletto-my-data-#{Date.current.iso8601}.json"
  end

  def each
    yield %({"exported_at":#{JSON.generate(Time.current)},"parletto_version":#{JSON.generate(Parletto::VERSION)})
    yield %(,"profile":#{JSON.generate(profile_data)})
    yield %(,"organizations":[)
    memberships.each_with_index do |membership, index|
      yield "," if index.positive?
      each_organization_chunk(membership) { |chunk| yield chunk }
    end
    yield "]}"
  end

  # The whole export as one String, for tests and the console
  def to_json(*)
    to_a.join
  end

  private

  def memberships
    @user.organization_memberships.includes(:organization).order(:id)
  end

  def profile_data
    {
      id: @user.id,
      name: @user.name,
      email: @user.email,
      title: @user.title,
      pronouns: @user.pronouns,
      description: @user.description,
      status: @user.custom_status,
      time_zone: @user.time_zone,
      theme: @user.theme,
      show_link_previews: @user.show_link_previews,
      presence_visible: @user.presence_visible,
      away_digest_enabled: @user.away_digest_enabled,
      notifications_paused_until: @user.notifications_paused_until_active,
      # Notification schedule: days Monday bit 0, minutes from local midnight
      notification_schedule_days: @user.notification_schedule_days,
      notification_schedule_start_minute: @user.notification_schedule_start_minute,
      notification_schedule_end_minute: @user.notification_schedule_end_minute,
      notification_schedule_hours: @user.notification_schedule_hours,
      notification_keywords: @user.notification_keywords.order(:keyword).pluck(:keyword),
      # "Block user": who they blocked, private to them
      blocked_users: @user.user_blocks.includes(:blocked).newest_first.map(&:as_client_json),
      created_at: @user.created_at
    }
  end

  def each_organization_chunk(membership)
    organization = membership.organization
    channels = readable_channels(organization, guest: membership.role == "guest")
    labels = channel_labels(channels)

    header = {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role: membership.role,
      joined_at: membership.created_at,
      channels: channels_data(channels, labels),
      saved_messages: saved_messages_data(channels, labels),
      reminders: reminders_data(channels, labels)
    }
    yield JSON.generate(header).delete_suffix("}")
    yield %(,"messages":[)
    first = true
    own_messages(channels).find_each(batch_size: BATCH_SIZE) do |message|
      yield "," unless first
      first = false
      yield JSON.generate(message_data(message, labels))
    end
    yield "]}"
  end

  # The channels the user can read now, as Channel#visible_to? decides:
  # public ones unless they are a guest, plus those they are a member of.
  # Deleted channels are left out.
  def readable_channels(organization, guest:)
    mine = organization.channels.not_deleted.where(id: @user.channel_memberships.select(:channel_id))
    return mine if guest

    mine.or(organization.channels.not_deleted.public_channels)
  end

  # Channel name, or for a DM the other members' names (as ChannelSummaries)
  def channel_labels(channels)
    dm_ids = channels.direct_messages.pluck(:id)
    dm_members = ChannelMembership.where(channel_id: dm_ids).where.not(user_id: @user.id)
      .joins(:user).order(:user_id).pluck(:channel_id, "users.name")
      .group_by(&:first).transform_values { |pairs| pairs.map(&:last) }

    channels.pluck(:id, :kind, :name).to_h do |id, kind, name|
      next [ id, name ] unless kind == "dm"

      others = dm_members.fetch(id, [])
      label = if others.empty?
        @user.name
      else
        names = others.first(3).join(", ")
        others.size > 3 ? "#{names}, …" : names
      end
      [ id, label ]
    end
  end

  # The user's channels with their own settings for each; public channels
  # they haven't joined still hold their messages, so they are listed too
  def channels_data(channels, labels)
    settings = @user.channel_memberships.where(channel_id: channels.select(:id))
      .pluck(:channel_id, :notification_level, :starred_at, :closed_at, :created_at)
      .to_h { |channel_id, level, starred_at, closed_at, joined_at| [ channel_id, { level: level, starred_at: starred_at, closed_at: closed_at, joined_at: joined_at } ] }

    channels.order(:id).pluck(:id, :kind, :archived_at).map do |id, kind, archived_at|
      setting = settings[id]
      {
        id: id,
        name: labels[id],
        kind: kind == "dm" ? "direct_message" : kind,
        archived_at: archived_at,
        member: !setting.nil?,
        joined_at: setting&.dig(:joined_at),
        notification_level: setting&.dig(:level),
        starred_at: setting&.dig(:starred_at),
        # A DM they closed (PCORE-827)
        closed_at: setting&.dig(:closed_at)
      }
    end
  end

  def own_messages(channels)
    Message.not_deleted.where(user_id: @user.id, channel_id: channels.select(:id))
      .includes(rich_text_content: { embeds_attachments: :blob })
  end

  def message_data(message, labels)
    {
      id: message.id,
      channel_id: message.channel_id,
      channel_name: labels[message.channel_id],
      created_at: message.created_at,
      edited_at: message.edited_at,
      body: message.plain_text,
      thread_parent_id: message.thread_root_id,
      attachments: attachment_filenames(message)
    }
  end

  def attachment_filenames(message)
    return [] unless message.rich_text_content

    message.rich_text_content.embeds.map { |attachment| attachment.blob.filename.to_s }
  end

  # Saved items and reminders on messages the user can still read, without
  # the message text
  def saved_messages_data(channels, labels)
    @user.saved_messages.joins(:message).merge(readable_messages(channels))
      .order(:created_at, :id).pluck(:message_id, "messages.channel_id", "messages.thread_root_id", :created_at, :completed_at)
      .map do |message_id, channel_id, thread_root_id, saved_at, completed_at|
        { message_id: message_id, channel_id: channel_id, channel_name: labels[channel_id],
          thread_parent_id: thread_root_id, saved_at: saved_at, completed_at: completed_at }
      end
  end

  def reminders_data(channels, labels)
    @user.message_reminders.joins(:message).merge(readable_messages(channels))
      .order(:remind_at, :id)
      .pluck(:message_id, "messages.channel_id", "messages.thread_root_id", :remind_at, :delivered_at, :created_at)
      .map do |message_id, channel_id, thread_root_id, remind_at, delivered_at, created_at|
        { message_id: message_id, channel_id: channel_id, channel_name: labels[channel_id],
          thread_parent_id: thread_root_id, remind_at: remind_at, delivered_at: delivered_at, created_at: created_at }
      end
  end

  def readable_messages(channels)
    Message.not_deleted.where(channel_id: channels.select(:id))
  end
end
