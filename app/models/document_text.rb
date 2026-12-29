# A channel document's text as people see it: the textContent of its
# rendered body, the HTML the API returns and the browser shows. Comment
# anchors (DocumentCommentThread) count their offsets in it, in UTF-16 code
# units as the browser's selection does.
#
# A thread's quote is wrapped in <mark data-comment-id="<thread id>"> in the
# stored HTML where it sits inside one text node (.wrap_marks), so its anchor
# follows edits that keep the mark. Nobody sees the marks: the body is
# rendered from the HTML without them (.without_marks), since an element can
# change the rendered layout's whitespace and with it the offsets. Where the
# marks are is read from a rendering in which each one is private-use
# characters around its text instead (.with_sentinels), which leaves the
# layout as it is.
class DocumentText
  MARK_SELECTOR = "mark"
  # [OPEN]<thread id>[ID_END]quoted text[CLOSE]
  OPEN = "\u{E000}"
  ID_END = "\u{E001}"
  CLOSE = "\u{E002}"
  SENTINELS = /[#{OPEN}#{ID_END}#{CLOSE}]/

  attr_reader :text, :marks

  # +stored_html+: the body as saved; the block renders HTML as the API does
  # (ChannelDocument.render_html)
  def self.build(stored_html, &render)
    stored_html = stored_html.to_s
    return new(render.call(stored_html)) unless stored_html.include?("<mark")

    new(render.call(with_sentinels(stored_html)))
  end

  # The stored HTML without the comment marks, for rendering
  def self.without_marks(stored_html)
    fragment = parse(stored_html)
    fragment.css(MARK_SELECTOR).each { |mark| unwrap(mark) }
    serialize(fragment)
  end

  def self.with_sentinels(stored_html)
    fragment = parse(stored_html)
    fragment.css(MARK_SELECTOR).each do |mark|
      id = Integer(mark["data-comment-id"].to_s, 10, exception: false)
      if id
        mark.prepend_child(Nokogiri::XML::Text.new("#{OPEN}#{id}#{ID_END}", fragment.document))
        mark.add_child(Nokogiri::XML::Text.new(CLOSE, fragment.document))
      end
      unwrap(mark)
    end
    serialize(fragment)
  end

  # The length of +string+ in UTF-16 code units
  def self.utf16_length(string)
    string.encode("UTF-16LE").bytesize / 2
  end

  # Wraps each [thread_id, quoted_text, near_offset] in +stored_html+ in a
  # mark, at the occurrence of the quote inside a single text node nearest
  # +near_offset+. A quote across nodes (formatting, paragraphs) gets none.
  # Marks of the same threads already there are unwrapped first. Returns the
  # new HTML, or nil if nothing changed.
  def self.wrap_marks(stored_html, anchors)
    fragment = parse(stored_html)
    ids = anchors.map { |id, _, _| id.to_s }
    fragment.css(MARK_SELECTOR).each { |mark| unwrap(mark) if ids.include?(mark["data-comment-id"]) }

    anchors.each do |thread_id, quoted_text, near_offset|
      next if quoted_text.blank?

      candidates = []
      offset = 0
      text_nodes(fragment).each do |node|
        content = node.content
        if node.ancestors(MARK_SELECTOR).none?
          index = 0
          while (found = content.index(quoted_text, index))
            candidates << [ node, found, offset + utf16_length(content[0...found]) ]
            index = found + 1
          end
        end
        offset += utf16_length(content)
      end
      next if candidates.empty?

      node, found, = candidates.min_by { |_, _, position| (position - near_offset).abs }
      content = node.content
      document = fragment.document
      mark = Nokogiri::XML::Node.new("mark", document)
      mark["data-comment-id"] = thread_id.to_s
      mark.content = quoted_text
      node.add_previous_sibling(Nokogiri::XML::Text.new(content[0...found], document)) if found.positive?
      after = content[(found + quoted_text.length)..]
      node.add_next_sibling(Nokogiri::XML::Text.new(after, document)) if after.present?
      node.replace(mark)
    end

    html = serialize(fragment)
    html == stored_html.to_s ? nil : html
  end

  # Parsed as Action Text parses it
  def self.parse(html)
    Nokogiri::HTML::DocumentFragment.parse(html.to_s)
  end

  # Unformatted: the default adds line breaks, which would change the text
  def self.serialize(fragment)
    fragment.to_html(save_with: Nokogiri::XML::Node::SaveOptions::AS_HTML)
  end

  def self.text_nodes(node)
    node.xpath(".//text()").reject { |text| text.ancestors("action-text-attachment").any? }
  end

  def self.unwrap(mark)
    mark.children.each { |child| mark.add_previous_sibling(child) }
    mark.remove
  end

  # +rendered_html+: as the browser gets it, sentinels and all
  def initialize(rendered_html)
    @text = +""
    @length = 0
    @marks = {}
    pending = nil
    Nokogiri::HTML5.fragment(rendered_html.to_s).xpath(".//text()").each do |node|
      content = node.content
      next append(content) unless content.match?(SENTINELS)

      content.scan(/#{OPEN}(\d+)#{ID_END}|#{CLOSE}|[^#{OPEN}#{ID_END}#{CLOSE}]+/o) do
        match = Regexp.last_match
        if match[1]
          pending = [ match[1].to_i, @length ]
        elsif match[0] == CLOSE
          id, start = pending
          pending = nil
          @marks[id] = [ start, @length ] if id && !@marks.key?(id)
        else
          append(match[0])
        end
      end
    end
  end

  # Where +quoted_text+ is now: its mark, else the occurrence nearest
  # +near_offset+, else nil (the text was changed or deleted).
  # [start_offset, end_offset] in UTF-16 code units.
  def locate(thread_id:, quoted_text:, near_offset:)
    # A mark whose text was edited inside still anchors, unless emptied
    range = marks[thread_id]
    return range if range && range[1] > range[0]

    positions = []
    index = 0
    while (found = text.index(quoted_text, index))
      positions << self.class.utf16_length(text[0...found])
      index = found + 1
    end
    start = positions.min_by { |position| (position - near_offset).abs }
    start && [ start, start + self.class.utf16_length(quoted_text) ]
  end

  private

  def append(string)
    @text << string
    @length += self.class.utf16_length(string)
  end
end
