module Parletto
  # bin/rails parletto:feedback:list[SINCE]: the feedback sent after SINCE,
  # oldest first, one block each, so a host operator can read it in a shell.
  class FeedbackList
    DEFAULT_SINCE = "7d".freeze

    # "7d" is 7 days ago, "2026-11-01" or "2026-11-01T09:00:00Z" a time;
    # nil when it is neither
    def self.parse_since(value, now: Time.current)
      value = value.to_s.strip.presence || DEFAULT_SINCE
      return now - Regexp.last_match(1).to_i.days if value =~ /\A(\d+)d\z/i

      Time.zone.iso8601(value)
    rescue ArgumentError
      begin
        Date.iso8601(value).in_time_zone
      rescue ArgumentError
        nil
      end
    end

    def initialize(since)
      @since = since
    end

    def items
      FeedbackItem.where(created_at: @since..).order(:created_at, :id).includes(:user, :organization)
    end

    def report
      items = self.items.to_a
      header = "#{items.size} feedback #{items.size == 1 ? 'item' : 'items'} since #{@since.iso8601}"
      ([ header ] + items.map { |item| block(item) }).join("\n\n")
    end

    private

    def block(item)
      version = [ item.app_version, item.revision && "(#{item.revision})" ].compact.join(" ")
      [
        "##{item.id} #{item.created_at.iso8601} #{item.user.name} <#{item.user.email}>",
        "Organization: #{item.organization&.name || '-'}",
        "Page: #{item.page_url || '-'}",
        "Version: #{version.presence || '-'}",
        "Browser: #{item.user_agent || '-'}",
        item.body
      ].join("\n")
    end
  end
end
