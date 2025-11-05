module MessagesHelper
  def highlight_mentions(content)
    # First, render the ActionText content properly so attachments are processed
    # ActionText needs to be rendered through the view system to process <action-text-attachment> tags
    Rails.logger.info "=== HIGHLIGHT_MENTIONS DEBUG ==="
    Rails.logger.info "Content class: #{content.class}"
    Rails.logger.info "Content present?: #{content.present?}"
    
    # Get the raw HTML which may contain unprocessed <action-text-attachment> tags
    html_content = content.to_s
    Rails.logger.info "Raw HTML from to_s: #{html_content.inspect}"
    Rails.logger.info "Contains action-text-attachment?: #{html_content.include?('action-text-attachment')}"
    
    # Process <action-text-attachment> tags manually if they exist
    # ActionText stores these as custom elements that need to be converted to rendered partials
    if html_content.include?('<action-text-attachment')
      Rails.logger.info "Found unprocessed action-text-attachment tags - processing manually"
      
      require 'nokogiri'
      doc = Nokogiri::HTML::DocumentFragment.parse(html_content)
      
      # Find all action-text-attachment elements
      attachment_elements = doc.css('action-text-attachment')
      Rails.logger.info "Found #{attachment_elements.count} action-text-attachment elements"
      
      attachment_elements.each do |element|
        Rails.logger.info "Processing attachment element: #{element.inspect}"
        Rails.logger.info "Element attributes: #{element.attributes.keys.join(', ')}"
        
        # Extract attributes from the element
        url = element[:url] || element[:href] || "#"
        filename = (element[:filename] || element[:name] || "File").to_s
        content_type = element[:'content-type'] || element[:content_type] || "application/octet-stream"
        filesize = (element[:filesize] || element[:size] || 0).to_i
        sgid = element[:sgid]
        
        Rails.logger.info "Extracted - url: #{url}, filename: #{filename}, content_type: #{content_type}, filesize: #{filesize}, sgid: #{sgid}"
        
        # Extract extension
        extension = filename.include?(".") ? filename.split(".").last.downcase : content_type.split("/").last
        extension ||= "file"
        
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
        
        # Replace the element with the rendered HTML
        element.replace(attachment_html)
        Rails.logger.info "Replaced attachment element with rendered HTML"
      end
      
      # Get the processed HTML
      html_content = doc.to_html
      Rails.logger.info "After processing attachments: #{html_content.inspect}"
    end

    # Debug: log the content to see what we're working with
    Rails.logger.info "Final HTML content for mention processing: #{html_content.inspect}"

    # Pattern to match @mentions - capture everything after @ until whitespace or end of string
    # This will match @John, @JohnDoe, @Matt Reeves, etc.
    mention_pattern = /@([^<>]+)/

    # Replace @mentions with highlighted spans using inline styles
    html_content.gsub(mention_pattern) do |match|
      username = $1
      Rails.logger.info "Found mention: @#{username}"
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
