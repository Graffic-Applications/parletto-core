# A channel document's text as people see it: the textContent of its
# rendered body, the HTML the API returns and the browser shows. Comment
# anchors (DocumentCommentThread) count their offsets in it, in UTF-16 code
# units as the browser's selection does.
#
# A thread's quote is wrapped in <mark data-comment-id="<thread id>"> in the
# stored HTML where it sits inside one text node (.wrap_marks), so its anchor
# follows edits that keep the mark. Action Text's sanitizer keeps the <mark>
# but drops its data attribute, so the rendered marks are matched to the
# stored ones by their order. The rendered HTML handed out has no marks.
class DocumentText
  MARK_SELECTOR = "mark"

  attr_reader :html, :text, :marks

  # +stored_html+: the body as saved; +rendered_html+: as rendered
  # (ChannelDocument.render_html)
  def self.build(stored_html, rendered_html)
    ids = stored_html.to_s.include?("<mark") ? mark_ids(stored_html) : []
    new(rendered_html.to_s, ids)
  end

  # The rendered HTML without the comment marks, for the API
  def self.strip_marks(html)
    html = html.to_s
    return html unless html.include?("<mark")

    fragment = Nokogiri::HTML5.fragment(html)
    fragment.css(MARK_SELECTOR).each { |mark| unwrap(mark) }
    fragment.to_html
  end

  def self.mark_ids(stored_html)
    Nokogiri::HTML::DocumentFragment.parse(stored_html).css(MARK_SELECTOR)
      .map { |mark| Integer(mark["data-comment-id"].to_s, 10, exception: false) }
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
    fragment = Nokogiri::HTML::DocumentFragment.parse(stored_html.to_s)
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

    html = fragment.to_html
    html == stored_html.to_s ? nil : html
  end

  def self.text_nodes(node)
    node.xpath(".//text()").reject { |text| text.ancestors("action-text-attachment").any? }
  end

  def self.unwrap(mark)
    mark.children.each { |child| mark.add_previous_sibling(child) }
    mark.remove
  end

  def initialize(rendered_html, mark_ids)
    fragment = Nokogiri::HTML5.fragment(rendered_html)
    rendered_marks = fragment.css(MARK_SELECTOR).to_a
    # Matched by order only while the counts agree
    by_node = rendered_marks.size == mark_ids.size ? rendered_marks.zip(mark_ids).to_h : {}

    @text = +""
    @length = 0
    @marks = {}
    walk(fragment, by_node)
    rendered_marks.each { |mark| self.class.unwrap(mark) }
    @html = rendered_marks.empty? ? rendered_html : fragment.to_html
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

  def walk(node, by_node)
    node.children.each do |child|
      if child.text?
        @text << child.content
        @length += self.class.utf16_length(child.content)
      elsif child.element?
        start = @length
        walk(child, by_node)
        id = by_node[child]
        @marks[id] = [ start, @length ] if id && !@marks.key?(id)
      end
    end
  end
end
