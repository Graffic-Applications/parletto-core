# Turns Slack's message markup ("mrkdwn") into the HTML the composer sends:
# lines in a <div> joined by <br>, <strong>, <em>, <del>, <code>, <pre>,
# <blockquote> for "> " and ">>>" quotes, <ul>/<ol> for "• ", "- " and "1. "
# lines, links, and mentions as text/x-mention content attachments that
# MentionParserService reads. Returns nil when there is no text left.
#
# Mentions of people who are members of the organization become chips. Anyone
# else Slack knows a name for (deleted users, people without an email) becomes
# "@Name" as text, and an unknown id stays "@U123". Channel references become
# "#name", from their label or from channels.json.
class SlackImport
  module Mrkdwn
    TOKEN = /<([^<>\s][^<>]*)>/
    FORMATS = [
      [ "*", "strong" ],
      [ "_", "em" ],
      [ "~", "del" ]
    ].freeze
    # Slack escapes ">" in message text, so a quote line starts with "&gt;"
    QUOTE_LINE = /\A&gt;[ \t]?/
    QUOTE_REST = /\A&gt;&gt;&gt;[ \t]?/
    BULLET_LINE = /\A[ \t]*[•◦▪\-][ \t]+(?=\S)/
    NUMBERED_LINE = /\A[ \t]*\d+[.)][ \t]+(?=\S)/

    # Who and what the tokens in a message refer to
    Context = Struct.new(:users_by_slack_id, :names_by_slack_id, :channel_names_by_id) do
      def initialize(users_by_slack_id: {}, names_by_slack_id: {}, channel_names_by_id: {})
        super(users_by_slack_id, names_by_slack_id, channel_names_by_id)
      end
    end

    def self.to_html(text, context = Context.new)
      return nil if text.strip.empty?

      html = text.split(/```/, -1).each_with_index.map do |part, index|
        if index.odd?
          "<pre>#{escape(plain(part.sub(/\A\n/, "").sub(/\n\z/, "")))}</pre>"
        else
          blocks(part, context)
        end
      end.join
      html.presence
    end

    # Groups the lines outside code blocks into quotes, lists and plain text
    def self.blocks(text, context)
      lines = text.split("\n", -1)
      # ">>>" quotes everything after it
      rest = lines.index { |line| line.match?(QUOTE_REST) }
      quoted_rest = rest ? [ lines[rest].sub(QUOTE_REST, "") ] + lines[(rest + 1)..] : nil
      lines = lines[0...rest] if rest

      html = lines.chunk_while { |a, b| line_kind(a) == line_kind(b) }.map do |chunk|
        case line_kind(chunk.first)
        when :quote then quote(chunk.map { |line| line.sub(QUOTE_LINE, "") }, context)
        when :bullet then list("ul", chunk.map { |line| line.sub(BULLET_LINE, "") }, context)
        when :numbered then list("ol", chunk.map { |line| line.sub(NUMBERED_LINE, "") }, context)
        else
          body = chunk.join("\n").strip
          body.empty? ? "" : "<div>#{inline(body, context)}</div>"
        end
      end.join
      html += quote(quoted_rest, context) if quoted_rest
      html
    end

    def self.line_kind(line)
      if line.match?(QUOTE_LINE) then :quote
      elsif line.match?(BULLET_LINE) then :bullet
      elsif line.match?(NUMBERED_LINE) then :numbered
      else :text
      end
    end

    def self.quote(lines, context)
      body = lines.join("\n").strip
      body.empty? ? "" : "<blockquote>#{inline(body, context)}</blockquote>"
    end

    def self.list(tag, items, context)
      "<#{tag}>#{items.map { |item| "<li>#{inline(item.strip, context)}</li>" }.join}</#{tag}>"
    end

    # Formatting is applied after links and mentions are swapped for
    # placeholders, so underscores in URLs and names are left alone
    def self.inline(text, context)
      tokens = []
      stash = ->(html) { tokens << html; "\u0000#{tokens.size - 1}\u0000" }

      text = text.gsub(/`([^`\n]+)`/) { stash.call("<code>#{escape(plain(Regexp.last_match(1)))}</code>") }
      text = text.gsub(TOKEN) { stash.call(token_html(Regexp.last_match(1), context)) }
      html = escape(unescape(text))
      FORMATS.each do |marker, tag|
        m = Regexp.escape(marker)
        html = html.gsub(/(?<![\p{Alnum}#{m}])#{m}(?=\S)([^#{m}\n]*?\S)#{m}(?![\p{Alnum}#{m}])/) { "<#{tag}>#{Regexp.last_match(1)}</#{tag}>" }
      end
      html.gsub("\n", "<br>").gsub(/\u0000(\d+)\u0000/) { tokens[Regexp.last_match(1).to_i] }
    end

    def self.token_html(token, context)
      target, label = token.split("|", 2)
      case target
      when /\A@(\w+)\z/
        slack_id = Regexp.last_match(1)
        user = context.users_by_slack_id[slack_id]
        unless user
          name = context.names_by_slack_id[slack_id] || (label && unescape(label).delete_prefix("@")) || slack_id
          return escape("@#{name}")
        end

        mention = %(<span class="mention">@#{escape(user.name)}</span>)
        %(<action-text-attachment content-type="text/x-mention" content="#{escape(mention)}"></action-text-attachment>)
      when /\A#(\w+)\z/
        name = label.presence && unescape(label) || context.channel_names_by_id[Regexp.last_match(1)] || Regexp.last_match(1)
        escape("##{name.delete_prefix("#")}")
      when /\A!(\w+)/
        escape(label ? unescape(label) : "@#{Regexp.last_match(1)}")
      when %r{\A(https?://|mailto:)}i
        url = unescape(target)
        %(<a href="#{escape(url)}">#{escape(unescape(label || target))}</a>)
      else
        escape(unescape(label || target))
      end
    end

    # Code keeps its text; links and mentions inside it become their label
    def self.plain(text)
      unescape(text.gsub(TOKEN) { (Regexp.last_match(1).split("|", 2)[1] || Regexp.last_match(1)) })
    end

    def self.unescape(text)
      text.gsub("&lt;", "<").gsub("&gt;", ">").gsub("&amp;", "&")
    end

    def self.escape(text)
      ERB::Util.html_escape(text)
    end
  end
end
