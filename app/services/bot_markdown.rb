# Turns a bot's Markdown (a document's body_markdown) into the Trix HTML the
# document editor saves, so a bot can write a document without building HTML.
# A small subset of CommonMark, the part Trix can show:
#
# - "# Heading" at any level becomes Trix's one heading (h1)
# - "- item", "* item", "+ item" and "1. item" lists, one level
# - "> quote" and ``` fenced code blocks (the language is dropped)
# - **bold**, __bold__, *italic*, _italic_, ~~strike~~, `code`
# - [text](https://…) links, http(s) and mailto only; others stay as text
# - other lines are paragraphs, one div each; a single line break is a <br>
#
# Everything else is text: it is escaped, never read as HTML.
class BotMarkdown
  LIST_ITEM = /\A\s{0,3}(?:([-*+])|(\d{1,9})[.)])\s+(.*)\z/
  HEADING = /\A\s{0,3}\#{1,6}\s+(.*?)(?:\s+#+)?\s*\z/
  QUOTE = /\A\s{0,3}>\s?(.*)\z/
  FENCE = /\A\s{0,3}(```|~~~)/
  RULE = /\A\s{0,3}([-*_])(?:\s*\1){2,}\s*\z/
  LINK_SCHEMES = %w[http https mailto].freeze

  def self.to_html(markdown)
    new(markdown).to_html
  end

  def initialize(markdown)
    @lines = markdown.to_s.gsub(/\r\n?/, "\n").split("\n")
  end

  def to_html
    blocks = []
    index = 0
    while index < @lines.length
      line = @lines[index]
      if line.strip.empty?
        index += 1
      elsif (fence = line[FENCE, 1])
        code = []
        index += 1
        while index < @lines.length && !@lines[index].lstrip.start_with?(fence)
          code << @lines[index]
          index += 1
        end
        index += 1
        blocks << "<pre>#{escape(code.join("\n"))}</pre>"
      elsif (heading = line[HEADING, 1])
        blocks << "<h1>#{inline(heading)}</h1>"
        index += 1
      elsif line.match?(RULE)
        index += 1
      elsif line.match?(QUOTE)
        quoted = []
        while index < @lines.length && (text = @lines[index][QUOTE, 1])
          quoted << text
          index += 1
        end
        blocks << "<blockquote>#{quoted.map { |text| inline(text) }.join("<br>")}</blockquote>"
      elsif (match = line.match(LIST_ITEM))
        ordered = match[2].present?
        items = []
        while index < @lines.length && (item = @lines[index].match(LIST_ITEM)) && item[2].present? == ordered
          items << item[3]
          index += 1
          # A wrapped item: indented lines that aren't a new item
          while index < @lines.length && @lines[index].match?(/\A\s+\S/) && !@lines[index].match?(LIST_ITEM)
            items[-1] = "#{items[-1]} #{@lines[index].strip}"
            index += 1
          end
        end
        tag = ordered ? "ol" : "ul"
        blocks << "<#{tag}>#{items.map { |text| "<li>#{inline(text)}</li>" }.join}</#{tag}>"
      else
        paragraph = []
        while index < @lines.length && paragraph_line?(@lines[index])
          paragraph << @lines[index].strip
          index += 1
        end
        blocks << "<div>#{paragraph.map { |text| inline(text) }.join("<br>")}</div>"
      end
    end
    blocks.join
  end

  private

  def paragraph_line?(line)
    !line.strip.empty? && !line.match?(FENCE) && !line.match?(HEADING) && !line.match?(QUOTE) &&
      !line.match?(LIST_ITEM) && !line.match?(RULE)
  end

  # Code spans first, so nothing inside them is formatted, then links, then
  # emphasis on the escaped text
  def inline(text)
    text.split(/(`[^`]+`)/).map.with_index do |part, position|
      position.odd? ? "<code>#{escape(part[1...-1])}</code>" : links(part)
    end.join
  end

  def links(text)
    out = +""
    rest = text
    while (match = rest.match(/\[([^\]]+)\]\(([^)\s]+)\)/))
      out << emphasis(escape(match.pre_match))
      out << link(match[1], match[2])
      rest = match.post_match
    end
    out << emphasis(escape(rest))
  end

  def link(label, url)
    scheme = url[/\A([a-z][a-z0-9+.-]*):/i, 1]&.downcase
    return emphasis(escape("[#{label}](#{url})")) unless LINK_SCHEMES.include?(scheme)

    %(<a href="#{escape(url)}">#{emphasis(escape(label))}</a>)
  end

  def emphasis(html)
    html
      .gsub(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/) { "<strong>#{Regexp.last_match(2)}</strong>" }
      .gsub(/~~(?=\S)(.+?)(?<=\S)~~/) { "<del>#{Regexp.last_match(1)}</del>" }
      .gsub(/(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/) { "<em>#{Regexp.last_match(1)}</em>" }
      .gsub(/(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])/) { "<em>#{Regexp.last_match(1)}</em>" }
  end

  def escape(text)
    ERB::Util.html_escape(text)
  end
end
