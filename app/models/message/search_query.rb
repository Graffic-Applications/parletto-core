# Splits a message search query into its filters and the text to match.
# `in:general` names a channel (case-insensitive, `#`
# optional), `in:@ana` the DMs with someone whose name starts with "ana", and
# `from:ana` the start of an author's name (`@` optional). `before:2026-10-01`
# and `after:2026-10-01` take a date (the day itself is left out of both),
# `on:2026-10-01` keeps that day only, and `during:2026-10` that month and
# `during:2026` that year. `is:thread` keeps thread replies. `has:link` keeps
# messages with a link, `has:file` those with a file, `has:image` those with
# an image file, `has:pin` pinned ones and `has:reaction` those with a
# reaction; several has: all apply. Quotes allow
# spaces: `in:"release planning"`, `in:@"ana l"`, `from:"ana l"`. Any other
# filter given twice keeps the last one. Everything else, in order, is the text, including filters with a value
# they don't understand (`before:soon`, `has:pizza`).
#
#   Message::SearchQuery.new("in:#General from:ana after:2026-10-01 deploy notes")
#   # => text "deploy notes", channel_name "General", author_prefix "ana",
#   #    after Date 2026-10-01
class Message::SearchQuery
  TOKEN = /(?<=\A|\s)(in|from|before|after|on|during|is|has):([#@]?)(?:"([^"]*)"|(\S+))(?=\s|\z)/i
  DATE = /\A\d{4}-\d{2}-\d{2}\z/
  # during: takes a month (YYYY-MM) or a year (YYYY)
  PERIOD = /\A(\d{4})(?:-(\d{2}))?\z/

  attr_reader :text, :channel_name, :dm_member_prefix, :author_prefix, :before, :after, :on, :during,
    :is_thread, :has_link, :has_file, :has_image, :has_pin, :has_reaction

  def initialize(raw)
    @channel_name = nil
    @dm_member_prefix = nil
    @author_prefix = nil
    @before = nil
    @after = nil
    @on = nil
    @during = nil
    @is_thread = false
    @has_link = false
    @has_file = false
    @has_image = false
    @has_pin = false
    @has_reaction = false
    @text = raw.to_s.gsub(TOKEN) { |token| take(token, $1.downcase, $2 + ($3 || $4)) }.squish
  end

  def filtered?
    channel_name.present? || dm_member_prefix.present? || author_prefix.present? ||
      before.present? || after.present? || on.present? || during.present? || is_thread ||
      has_link || has_file || has_image || has_pin || has_reaction
  end

  # The days during: covers, first to last ("2026-02" is Feb 1..Feb 28)
  def during_dates
    return unless during

    year, month = during.split("-").map(&:to_i)
    month ? Date.new(year, month).all_month : Date.new(year).all_year
  end

  def to_h
    {
      text: text, channel_name: channel_name, dm_member_prefix: dm_member_prefix, author_prefix: author_prefix,
      before: before, after: after, on: on, during: during, is_thread: is_thread, has_link: has_link,
      has_file: has_file, has_image: has_image, has_pin: has_pin, has_reaction: has_reaction
    }
  end

  private

  # Stores the filter and drops the token, or keeps the token as text when
  # there is nothing after the prefix (`in:#`, `from:""`) or the value isn't
  # one the filter takes
  def take(token, key, value)
    value = value.squish
    case key
    when "in"
      if value.start_with?("@")
        name = value.delete_prefix("@").strip
        return token if name.empty?

        @dm_member_prefix = name
        @channel_name = nil
      else
        name = value.delete_prefix("#").strip
        return token if name.empty?

        @channel_name = name
        @dm_member_prefix = nil
      end
    when "from"
      name = value.delete_prefix("@").strip
      return token if name.empty?

      @author_prefix = name
    when "before", "after", "on"
      date = parse_date(value)
      return token unless date

      instance_variable_set(:"@#{key}", date)
    when "during"
      period = parse_period(value)
      return token unless period

      @during = period
    when "is"
      return token unless value.casecmp?("thread")

      @is_thread = true
    when "has"
      case value.downcase
      when "link" then @has_link = true
      when "file" then @has_file = true
      when "image" then @has_image = true
      when "pin" then @has_pin = true
      when "reaction" then @has_reaction = true
      else return token
      end
    end
    ""
  end

  def parse_date(value)
    Date.iso8601(value) if value.match?(DATE)
  rescue Date::Error
    nil
  end

  # "2026" or "2026-12" as given, or nil for anything else (a month past 12)
  def parse_period(value)
    match = PERIOD.match(value)
    return unless match
    return if match[2] && !match[2].to_i.between?(1, 12)

    value
  end
end
