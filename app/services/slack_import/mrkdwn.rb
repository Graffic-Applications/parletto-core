# Turns Slack's message markup ("mrkdwn") into the HTML the composer sends:
# lines in a <div> joined by <br>, <strong>, <em>, <del>, <code>, <pre>, links,
# and mentions as text/x-mention content attachments that MentionParserService
# reads. Returns nil when there is no text left, e.g. a file-only message.
class SlackImport
  module Mrkdwn
    TOKEN = /<([^<>\s][^<>]*)>/
    FORMATS = [
      [ "*", "strong" ],
      [ "_", "em" ],
      [ "~", "del" ]
    ].freeze

    def self.to_html(text, users_by_slack_id:)
      return nil if text.strip.empty?

      html = text.split(/```/, -1).each_with_index.map do |part, index|
        if index.odd?
          "<pre>#{escape(plain(part.sub(/\A\n/, "").sub(/\n\z/, "")))}</pre>"
        elsif part.strip.empty?
          ""
        else
          "<div>#{inline(part.strip, users_by_slack_id)}</div>"
        end
      end.join
      html.presence
    end

    # Formatting is applied after links and mentions are swapped for
    # placeholders, so underscores in URLs and names are left alone
    def self.inline(text, users_by_slack_id)
      tokens = []
      stash = ->(html) { tokens << html; "\u0000#{tokens.size - 1}\u0000" }

      text = text.gsub(/`([^`\n]+)`/) { stash.call("<code>#{escape(plain(Regexp.last_match(1)))}</code>") }
      text = text.gsub(TOKEN) { stash.call(token_html(Regexp.last_match(1), users_by_slack_id)) }
      html = escape(unescape(text))
      FORMATS.each do |marker, tag|
        m = Regexp.escape(marker)
        html = html.gsub(/(?<![\p{Alnum}#{m}])#{m}(?=\S)([^#{m}\n]*?\S)#{m}(?![\p{Alnum}#{m}])/) { "<#{tag}>#{Regexp.last_match(1)}</#{tag}>" }
      end
      html.gsub("\n", "<br>").gsub(/\u0000(\d+)\u0000/) { tokens[Regexp.last_match(1).to_i] }
    end

    def self.token_html(token, users_by_slack_id)
      target, label = token.split("|", 2)
      case target
      when /\A@(\w+)\z/
        user = users_by_slack_id[Regexp.last_match(1)]
        return escape("@#{unescape(label || Regexp.last_match(1))}") unless user

        mention = %(<span class="mention">@#{escape(user.name)}</span>)
        %(<action-text-attachment content-type="text/x-mention" content="#{escape(mention)}"></action-text-attachment>)
      when /\A#\w+\z/
        escape("##{unescape(label || target.delete_prefix("#"))}")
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
