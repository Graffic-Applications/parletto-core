module MessagesHelper
  def highlight_mentions(content)
    # First, render the ActionText content properly so attachments are processed
    # ActionText needs to be rendered through the view system to process <action-text-attachment> tags

    # Get the raw HTML which may contain unprocessed <action-text-attachment> tags
    html_content = content.to_s

    # Process <action-text-attachment> tags manually if they exist
    # ActionText stores these as custom elements that need to be converted to rendered partials
    if html_content.include?("<action-text-attachment")
      require "nokogiri"
      doc = Nokogiri::HTML::DocumentFragment.parse(html_content)

      # Find all action-text-attachment elements
      attachment_elements = doc.css("action-text-attachment")

      attachment_elements.each do |element|
        # Extract attributes from the element
        url = element[:url] || element[:href] || "#"
        filename = (element[:filename] || element[:name] || "File").to_s
        content_type = element[:'content-type'] || element[:content_type] || "application/octet-stream"
        filesize = (element[:filesize] || element[:size] || 0).to_i
        sgid = element[:sgid] || element["sgid"] || nil

        # Extract extension
        extension = filename.include?(".") ? filename.split(".").last.downcase : content_type.split("/").last
        extension ||= "file"

        # Check if this is an image
        is_image = content_type.to_s.start_with?("image/")

        # Create the rendered attachment HTML (matching the _attachment.html.erb partial)
        # Escape values for JSON and HTML
        escaped_filename = ERB::Util.html_escape(filename)
        escaped_content_type = ERB::Util.html_escape(content_type)
        escaped_url = ERB::Util.html_escape(url)
        escaped_sgid = sgid ? ERB::Util.html_escape(sgid) : nil

        # Build JSON for data-trix-attachment attribute (escape quotes)
        json_data = {
          contentType: content_type,
          filename: filename,
          filesize: filesize,
          url: url
        }.to_json

        # Build data attributes for SGID
        sgid_attr = escaped_sgid ? " data-attachment-sgid=\"#{escaped_sgid}\"" : ""
        link_sgid_attr = escaped_sgid ? " data-sgid=\"#{escaped_sgid}\"" : ""

        # Render images as <img> tags, other files as badges
        if is_image
          size_html = filesize > 0 ? "<span class=\"attachment__size\">#{number_to_human_size(filesize)}</span>" : ""
          attachment_html = <<~HTML
            <figure class="attachment attachment--preview attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}"#{sgid_attr}>
              <img src="#{escaped_url}" alt="#{escaped_filename}" class="attachment__preview-image attachment-link" style="max-width: 100%; height: auto; border-radius: 0.5rem; display: block; cursor: pointer;"#{link_sgid_attr}>
              <a href="#{escaped_url}" target="_blank" class="flex items-center gap-2 text-decoration-none attachment__fallback attachment-link"#{link_sgid_attr}>
                <figcaption class="attachment__caption">
                  <span class="attachment__name">#{escaped_filename}</span>
                  #{size_html}
                </figcaption>
              </a>
            </figure>
          HTML
        else
          size_html = filesize > 0 ? "<span class=\"attachment__size\">#{number_to_human_size(filesize)}</span>" : ""
          attachment_html = <<~HTML
            <figure class="attachment attachment--file attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}"#{sgid_attr}>
              <a href="#{escaped_url}" target="_blank" class="flex items-center gap-2 text-decoration-none attachment-link"#{link_sgid_attr}>
                <figcaption class="attachment__caption">
                  <span class="attachment__name">#{escaped_filename}</span>
                  #{size_html}
                </figcaption>
              </a>
            </figure>
          HTML
        end

        # Replace the element with the rendered HTML
        element.replace(attachment_html)
      end

      # Get the processed HTML
      html_content = doc.to_html
    end

    # Remove zero-width non-breaking space spans that Action Text adds around block elements
    # These are added by Action Text to preserve formatting but are not needed in the output
    require "nokogiri" unless defined?(Nokogiri)
    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)

    # Find and remove spans that only contain zero-width characters or whitespace
    # Only remove spans with no meaningful attributes (Action Text's zero-width spans have no classes/ids)
    doc.css("span").each do |span|
      text_content = span.text
      # Only remove if:
      # 1. Span has no class, id, or data attributes (Action Text's zero-width spans are plain)
      # 2. Text content is empty or only contains zero-width characters/whitespace
      has_attributes = span.attributes.any? { |k, v| k != "style" }
      if !has_attributes && (text_content.empty? || text_content.match?(/^[\uFEFF\u200B\u200C\u200D\s]*$/))
        span.remove
      end
    end

    # Remove <br> tags that appear immediately before or after block elements (like figures)
    # Action Text adds these for formatting but they're not needed
    doc.css("br").each do |br|
      # Find the next non-text sibling (skip whitespace text nodes)
      next_element = br.next_sibling
      while next_element && next_element.text? && next_element.text.strip.empty?
        next_element = next_element.next_sibling
      end

      # Find the previous non-text sibling (skip whitespace text nodes)
      prev_element = br.previous_sibling
      while prev_element && prev_element.text? && prev_element.text.strip.empty?
        prev_element = prev_element.previous_sibling
      end

      # Remove if next element is a block element (figure, div, etc.)
      if next_element && next_element.element? && %w[figure div p].include?(next_element.name)
        br.remove
      # Remove if previous element is a block element
      elsif prev_element && prev_element.element? && %w[figure div p].include?(prev_element.name)
        br.remove
      end
    end

    html_content = doc.to_html

    # Pattern to match @mentions - capture everything after @ until whitespace or end of string
    # This will match @John, @JohnDoe, @Matt Reeves, etc.
    mention_pattern = /@([^<>]+)/

    # Replace @mentions with highlighted spans using inline styles
    html_content.gsub(mention_pattern) do |match|
      username = $1
      "<span class=\"mention\" style=\"background-color: #0d9488; color: white; padding: 2px 6px; border-radius: 4px; font-weight: 500; font-size: 0.875rem; display: inline-block;\">@#{username}</span>"
    end.html_safe
  end

  def reactions_for_message(message)
    message.reactions_grouped_by_emoji
  end

  def render_reactions(message)
    render partial: "messages/reactions", locals: { message: message }
  end

  def user_reacted?(message, user, emoji)
    message.reactions.exists?(user: user, emoji: emoji)
  end

  def top_reactions_for_message(message, limit = 5)
    grouped = reactions_for_message(message)
    grouped.sort_by { |r| -r[:count] }.first(limit)
  end
end
