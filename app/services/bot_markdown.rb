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
# Everything else is text: it is escaped, never read as HTML. Lines and
# inline spans are read with string scans, not backtracking patterns, so the
# time stays linear in the length of the text.
class BotMarkdown
  LINK_SCHEMES = %w[http https mailto].freeze
  RULE_CHARACTERS = %w[- * _].freeze
  # Pairs first, so "**" isn't read as two "*"
  DELIMITERS = { "**" => "strong", "__" => "strong", "~~" => "del", "*" => "em", "_" => "em" }.freeze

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
      content = line.strip
      if content.empty? || rule?(content)
        index += 1
      elsif (fence = fence(content))
        code = []
        index += 1
        while index < @lines.length && !@lines[index].lstrip.start_with?(fence)
          code << @lines[index]
          index += 1
        end
        index += 1
        blocks << "<pre>#{escape(code.join("\n"))}</pre>"
      elsif (heading = heading(content))
        blocks << "<h1>#{inline(heading)}</h1>"
        index += 1
      elsif content.start_with?(">")
        quoted = []
        while index < @lines.length && (text = @lines[index].strip).start_with?(">")
          quoted << text.delete_prefix(">").strip
          index += 1
        end
        blocks << "<blockquote>#{quoted.map { |text| inline(text) }.join("<br>")}</blockquote>"
      elsif (first = list_item(content))
        ordered = first[0]
        items = []
        while index < @lines.length && (item = list_item(@lines[index].strip)) && item[0] == ordered
          items << item[1]
          index += 1
          # A wrapped item: indented lines that aren't a new item
          while index < @lines.length && continuation?(@lines[index])
            items[-1] = "#{items[-1]} #{@lines[index].strip}"
            index += 1
          end
        end
        tag = ordered ? "ol" : "ul"
        blocks << "<#{tag}>#{items.map { |text| "<li>#{inline(text)}</li>" }.join}</#{tag}>"
      else
        paragraph = []
        while index < @lines.length && paragraph_line?(@lines[index].strip)
          paragraph << @lines[index].strip
          index += 1
        end
        blocks << "<div>#{paragraph.map { |text| inline(text) }.join("<br>")}</div>"
      end
    end
    blocks.join
  end

  private

  def paragraph_line?(content)
    !content.empty? && !rule?(content) && !fence(content) && !heading(content) &&
      !content.start_with?(">") && !list_item(content)
  end

  def fence(content)
    [ "```", "~~~" ].find { |fence| content.start_with?(fence) }
  end

  # The heading's text without its #s, or nil
  def heading(content)
    level = content.each_char.take_while { |char| char == "#" }.length
    return if level.zero? || level > 6
    return "" if content.length == level
    return unless content[level] == " "

    text = content[level..].strip
    # Closing #s, after a space
    closing = text.reverse.each_char.take_while { |char| char == "#" }.length
    trimmed = text[0...(text.length - closing)]
    closing.positive? && (trimmed.empty? || trimmed.end_with?(" ")) ? trimmed.rstrip : text
  end

  # [ordered?, text] for "- item", "* item", "+ item", "1. item" or "1) item"
  def list_item(content)
    if [ "-", "*", "+" ].include?(content[0]) && content[1] == " "
      [ false, content[2..].strip ]
    else
      digits = content.each_char.take_while { |char| char.between?("0", "9") }.length
      return unless digits.between?(1, 9) && [ ".", ")" ].include?(content[digits]) && content[digits + 1] == " "

      [ true, content[(digits + 2)..].strip ]
    end
  end

  def continuation?(line)
    line.start_with?(" ", "\t") && !line.strip.empty? && !list_item(line.strip)
  end

  # Three or more of one of -, * or _, spaces allowed between
  def rule?(content)
    characters = content.delete(" ")
    characters.length >= 3 && RULE_CHARACTERS.include?(characters[0]) && characters.squeeze.length == 1
  end

  # One line's spans. Code first: nothing inside it is formatted.
  def inline(text)
    out = +""
    position = 0
    # Where each delimiter was last found (or :none), so a line full of
    # unmatched ones isn't searched again and again
    found = {}
    while position < text.length
      span, position_after = code_span(text, position, found) ||
        link(text, position, found) ||
        emphasis(text, position, found)
      if span
        out << span
        position = position_after
      else
        out << escape(text[position])
        position += 1
      end
    end
    out
  end

  # The next +needle+ at or after +from+. Positions only move forward
  # within a line, so a remembered match still ahead of +from+ is the next.
  def find(text, needle, from, found)
    last = found[needle]
    return if last == :none
    return last if last && last >= from

    index = text.index(needle, from)
    found[needle] = index || :none
    index
  end

  def code_span(text, position, found)
    return unless text[position] == "`"

    close = find(text, "`", position + 1, found)
    return unless close && close > position + 1

    [ "<code>#{escape(text[(position + 1)...close])}</code>", close + 1 ]
  end

  def link(text, position, found)
    return unless text[position] == "["

    middle = find(text, "](", position + 1, found)
    return unless middle && middle > position + 1

    close = find(text, ")", middle + 2, found)
    return unless close

    label = text[(position + 1)...middle]
    url = text[(middle + 2)...close]
    return if label.include?("]") || url.empty? || url.match?(/\s/)

    scheme = url.split(":", 2).first.downcase if url.include?(":")
    return [ escape(text[position..close]), close + 1 ] unless LINK_SCHEMES.include?(scheme)

    [ %(<a href="#{escape(url)}">#{inline(label)}</a>), close + 1 ]
  end

  def emphasis(text, position, found)
    delimiter = DELIMITERS.keys.find { |key| text[position, key.length] == key }
    return unless delimiter

    start = position + delimiter.length
    return if text[start].nil? || text[start] == " "
    # Inside a word, _ is a letter: snake_case stays as it is
    return if delimiter.start_with?("_") && position.positive? && word_character?(text[position - 1])

    close = find(text, delimiter, start + 1, found)
    # "*" also finds the first half of a "**": that isn't its end
    close = nil if close && delimiter.length == 1 && text[close + 1] == delimiter
    return unless close && text[close - 1] != " "
    return if delimiter.start_with?("_") && word_character?(text[close + delimiter.length])

    tag = DELIMITERS.fetch(delimiter)
    [ "<#{tag}>#{inline(text[start...close])}</#{tag}>", close + delimiter.length ]
  end

  def word_character?(char)
    !char.nil? && char.match?(/\w/)
  end

  def escape(text)
    ERB::Util.html_escape(text)
  end
end
