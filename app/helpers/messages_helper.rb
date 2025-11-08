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

        # Build JSON for data-trix-attachment attribute (escape quotes)
        json_data = {
          contentType: content_type,
          filename: filename,
          filesize: filesize,
          url: url
        }.to_json

        # Render images as <img> tags, other files as badges
        if is_image
          size_html = filesize > 0 ? "<span class=\"attachment__size\">#{number_to_human_size(filesize)}</span>" : ""
          attachment_html = <<~HTML
            <figure class="attachment attachment--preview attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}">
              <img src="#{escaped_url}" alt="#{escaped_filename}" class="attachment__preview-image" style="max-width: 100%; height: auto; border-radius: 0.5rem; display: block;">
              <a href="#{escaped_url}" target="_blank" class="flex items-center gap-2 text-decoration-none attachment__fallback">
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
            <figure class="attachment attachment--file attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}">
              <a href="#{escaped_url}" target="_blank" class="flex items-center gap-2 text-decoration-none">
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
