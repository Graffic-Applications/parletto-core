# Organization settings → Analytics, owners only: counts, never content.
# How many members there are and how many were active (posted, or read a
# channel) in the last 1, 7 and 30 days; messages per day over the last DAYS
# days (UTC), split into public channels, private channels and DMs; the busiest
# channels the viewer can see; and the files shared in messages and the
# storage they take. No message text, file names or per-person counts.
#
# A fixed number of aggregate queries (six) on existing indexes, whatever the
# size of the organization: messages are read by
# (channel_id, created_at, id) over the organization's channels. Written
# messages only (no "joined" lines); deleted messages and deleted channels
# count out, archived channels count in.
class Organization::Analytics
  DAYS = 30
  ACTIVE_WINDOWS = [ 1, 7, 30 ].freeze
  NEW_MEMBER_WINDOWS = [ 7, 30 ].freeze
  TOP_CHANNELS = 10
  # Marks the queries below, so a test can count them on any adapter
  ANNOTATION = "organization_analytics".freeze

  def initialize(organization:, viewer:, now: Time.current)
    @organization = organization
    @viewer = viewer
    @now = now.utc
    # Today and the DAYS - 1 whole days before it, in UTC
    @first_day = @now.to_date - (DAYS - 1)
    @since = @first_day.beginning_of_day.utc
  end

  def as_json(*)
    {
      generated_at: @now.iso8601,
      days: DAYS,
      members: members,
      messages_per_day: messages_per_day,
      top_channels: top_channels,
      files: files
    }
  end

  private

  def members
    total, *joined = @organization.organization_memberships.annotate(ANNOTATION).pick(
      Arel.sql("COUNT(*)"),
      *NEW_MEMBER_WINDOWS.map { |days| sql("SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END)", @now - days.days) }
    )
    {
      total: total.to_i,
      active: ACTIVE_WINDOWS.zip(active_members).to_h { |days, count| [ days.to_s, count ] },
      new: NEW_MEMBER_WINDOWS.zip(joined.map(&:to_i)).to_h { |days, count| [ days.to_s, count ] }
    }
  end

  # One query: today's members who posted or read anything in the
  # organization within each window, a member counted once per window.
  # People who left and bots aren't members, so they never count.
  def active_members
    in_organization = { channels: { organization_id: @organization.id } }
    member = OrganizationMembership.arel_table[:user_id]
    columns = ACTIVE_WINDOWS.map do |days|
      since = @now - days.days
      posted = Message.written.joins(:channel).where(in_organization)
        .where(messages: { created_at: since.. }).select("messages.user_id")
      read = ChannelMembership.joins(:channel).where(in_organization)
        .where(channel_memberships: { last_read_at: since.. }).select("channel_memberships.user_id")
      active = Arel::Nodes::Case.new.when(member.in(posted.arel).or(member.in(read.arel))).then(1)
      Arel::Nodes::Count.new([ active ])
    end
    @organization.organization_memberships
      .annotate(ANNOTATION)
      .pick(*columns)
      .map(&:to_i)
  end

  # One query: written messages per UTC day and channel kind. Every day
  # is listed, quiet ones at 0, oldest first.
  def messages_per_day
    counts = recent_messages
      .group(Arel.sql("DATE(messages.created_at)"), "channels.kind")
      .count
    by_day = Hash.new { |hash, day| hash[day] = { "public_channel" => 0, "private_channel" => 0, "dm" => 0 } }
    counts.each do |(day, kind), count|
      by_day[day.to_s][kind_name(kind)] = count
    end
    (@first_day..@now.to_date).map do |day|
      split = by_day[day.iso8601]
      { date: day.iso8601, public: split["public_channel"], private: split["private_channel"], dms: split["dm"] }
    end
  end

  # One query: the busiest channels over DAYS days. Public channels and the
  # private ones the viewer is in; DMs never, they're only a total above.
  def top_channels
    visible = Channel.where(kind: :public_channel)
      .or(Channel.where(kind: :private_channel, id: @viewer.channel_memberships.select(:channel_id)))
    recent_messages
      .merge(visible)
      .group("channels.id", "channels.name", "channels.kind")
      .order(Arel.sql("COUNT(*) DESC"), "channels.name", "channels.id")
      .limit(TOP_CHANNELS)
      .pluck("channels.id", "channels.name", "channels.kind", Arel.sql("COUNT(*)"))
      .map do |id, name, kind, count|
        { id: id, name: name, private: kind_name(kind) == "private_channel", messages: count.to_i }
      end
  end

  # Two queries: files embedded in live messages (all time and over DAYS
  # days), and the bytes those files take, each file once however often
  # it's shared. Counts and sizes only, never a name.
  def files
    shared = ActiveStorage::Attachment
      .joins("INNER JOIN action_text_rich_texts ON action_text_rich_texts.id = active_storage_attachments.record_id")
      .joins("INNER JOIN messages ON messages.id = action_text_rich_texts.record_id")
      .joins("INNER JOIN channels ON channels.id = messages.channel_id")
      .where(record_type: "ActionText::RichText", name: "embeds")
      .where(action_text_rich_texts: { record_type: "Message", name: "content" })
      .where(messages: { deleted_at: nil }, channels: { organization_id: @organization.id, deleted_at: nil })
      .annotate(ANNOTATION)
    count, recent = shared.pick(
      Arel.sql("COUNT(*)"),
      sql("SUM(CASE WHEN messages.created_at >= ? THEN 1 ELSE 0 END)", @since)
    )
    bytes = ActiveStorage::Blob.where(id: shared.select(:blob_id)).annotate(ANNOTATION).sum(:byte_size)
    { shared: count.to_i, shared_recent: recent.to_i, bytes: bytes.to_i }
  end

  def recent_messages
    Message.not_deleted.written
      .joins(:channel).merge(Channel.not_deleted.where(organization_id: @organization.id))
      .where(messages: { created_at: @since.. })
      .annotate(ANNOTATION)
  end

  # The enum's name, whether the adapter gave back the name or the number
  def kind_name(kind)
    kind.is_a?(Integer) ? Channel.kinds.key(kind) : kind.to_s
  end

  def sql(fragment, *binds)
    Arel.sql(ActiveRecord::Base.sanitize_sql_array([ fragment, *binds ]))
  end
end
