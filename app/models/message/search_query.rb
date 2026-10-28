# Splits a message search query into its filters and the text to match
# (PCORE-200). `in:general` names a channel (case-insensitive, `#` optional)
# and `from:ana` the start of an author's name (`@` optional). Quotes allow
# spaces: `in:"release planning"`, `from:"ana l"`. A filter given twice keeps
# the last one. Everything else, in order, is the text.
#
#   Message::SearchQuery.new("in:#General from:ana deploy notes")
#   # => text "deploy notes", channel_name "General", author_prefix "ana"
class Message::SearchQuery
  TOKEN = /(?<=\A|\s)(in|from):(?:"([^"]*)"|(\S+))(?=\s|\z)/i

  attr_reader :text, :channel_name, :author_prefix

  def initialize(raw)
    @channel_name = nil
    @author_prefix = nil
    @text = raw.to_s.gsub(TOKEN) { |token| take(token, $1.downcase, $2 || $3) }.squish
  end

  def filtered?
    channel_name.present? || author_prefix.present?
  end

  def to_h
    { text: text, channel_name: channel_name, author_prefix: author_prefix }
  end

  private

  # Stores the filter and drops the token, or keeps the token as text when
  # there is nothing after the prefix (`in:#`, `from:""`)
  def take(token, key, value)
    value = value.squish.delete_prefix(key == "in" ? "#" : "@").strip
    return token if value.empty?

    if key == "in"
      @channel_name = value
    else
      @author_prefix = value
    end
    ""
  end
end
