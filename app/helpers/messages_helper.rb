module MessagesHelper
  include ActionView::Helpers::NumberHelper

  def highlight_mentions(content, organization: nil)
    # First, render the ActionText content properly so attachments are processed
    # ActionText needs to be rendered through the view system to process <action-text-attachment> tags

    # Get the raw HTML which may contain unprocessed <action-text-attachment> tags
    html_content = content.to_s

    # Use provided organization or fall back to current_organization if available
    org = organization || (respond_to?(:current_organization) ? current_organization : nil)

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
        mention_content = element[:content] || element["content"]

        # Check if this is a mention attachment
        if content_type.to_s == "text/x-mention" && mention_content.present?
          # Replace the element with the mention content directly
          element.replace(mention_content)
          next
        end

        # Refresh R2 URL if needed (presigned URLs expire, so we need fresh ones)
        url = refresh_r2_url_if_needed(url: url, sgid: sgid, organization: org) || url

        # Extract extension
        extension = filename.include?(".") ? filename.split(".").last.downcase : content_type.split("/").last
        extension ||= "file"

        # Check if this is an image, video, or audio
        is_image = content_type.to_s.start_with?("image/")
        is_video = content_type.to_s.start_with?("video/")
        is_audio = content_type.to_s.start_with?("audio/")

        # Web-native video formats that browsers can play
        # MP4 (H.264), WebM, and OGG are widely supported
        web_video_types = [ "video/mp4", "video/webm", "video/ogg" ]
        is_web_video = is_video && web_video_types.include?(content_type.to_s.downcase)

        # Web-native audio formats that browsers can play
        # MP3, OGG, WAV, and AAC are widely supported
        web_audio_types = [ "audio/mpeg", "audio/mp3", "audio/ogg", "audio/wav", "audio/wave", "audio/aac", "audio/webm" ]
        is_web_audio = is_audio && web_audio_types.include?(content_type.to_s.downcase)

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

        # Render images, videos, audio, or other files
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
        elsif is_web_video
          size_html = filesize > 0 ? "<span class=\"attachment__size\">#{number_to_human_size(filesize)}</span>" : ""
          attachment_html = <<~HTML
            <figure class="attachment attachment--preview attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}"#{sgid_attr}>
              <video class="plyr-video" controls crossorigin="anonymous" preload="metadata" style="max-width: 100%; border-radius: 0.5rem;">
                <source src="#{escaped_url}" type="#{escaped_content_type}"#{link_sgid_attr}>
                <div class="p-4 text-center text-gray-600">
                  <p class="mb-2">Your browser doesn't support this video format.</p>
                  <a href="#{escaped_url}" target="_blank" class="text-teal-600 hover:text-teal-700 underline"#{link_sgid_attr}>Download video</a>
                </div>
              </video>
              <figcaption class="attachment__caption mt-2">
                <span class="attachment__name">#{escaped_filename}</span>
                #{size_html}
              </figcaption>
            </figure>
          HTML
        elsif is_web_audio
          size_html = filesize > 0 ? "<span class=\"attachment__size\">#{number_to_human_size(filesize)}</span>" : ""
          attachment_html = <<~HTML
            <figure class="attachment attachment--preview attachment--#{extension}" data-trix-attachment='#{json_data}' data-trix-content-type="#{escaped_content_type}"#{sgid_attr}>
              <audio class="plyr-audio" controls crossorigin="anonymous" preload="metadata" style="width: 100%;">
                <source src="#{escaped_url}" type="#{escaped_content_type}"#{link_sgid_attr}>
                <div class="p-4 text-center text-gray-600">
                  <p class="mb-2">Your browser doesn't support this audio format.</p>
                  <a href="#{escaped_url}" target="_blank" class="text-teal-600 hover:text-teal-700 underline"#{link_sgid_attr}>Download audio</a>
                </div>
              </audio>
              <figcaption class="attachment__caption mt-2">
                <span class="attachment__name">#{escaped_filename}</span>
                #{size_html}
              </figcaption>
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

    # Re-parse to process mentions (we need a fresh doc after the br removal)
    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)

    # Pattern to match @mentions - capture everything after @ until whitespace, < or > (to avoid matching inside HTML tags and multi-word matches)
    mention_pattern = /@([^\s<>]+)/

    # Find all text nodes and process mentions that aren't already inside mention spans
    # We need to collect nodes first because modifying during traversal can cause issues
    text_nodes_to_process = []
    doc.traverse do |node|
      next unless node.text?
      next if node.ancestors.any? { |ancestor| ancestor.element? && ancestor["class"]&.include?("mention") }
      text_nodes_to_process << node if node.content.match?(mention_pattern)
    end

    # Process each text node
    text_nodes_to_process.each do |node|
      # Replace @mentions in this text node
      new_content = node.content.gsub(mention_pattern) do |match|
        username = $1
        "<span class=\"mention\">@#{username}</span>"
      end

      # If content changed, replace the text node with the new HTML
      if new_content != node.content
        # Parse the new content and replace the text node
        fragment = Nokogiri::HTML::DocumentFragment.parse(new_content)
        # Replace the text node with all children from the fragment
        fragment.children.reverse.each do |child|
          node.add_next_sibling(child)
        end
        node.remove
      end
    end

    # Ensure links in message content open in a new tab.
    # This affects both channel view and thread panel since they render the same HTML.
    doc.css("a[href]").each do |a|
      href = a["href"].to_s
      next if href.blank?
      next if href.start_with?("#")
      next if href.downcase.start_with?("javascript:")

      a["target"] = "_blank"

      # Ensure rel contains noopener + noreferrer for security.
      rel_tokens = a["rel"].to_s.split(/\s+/).reject(&:blank?)
      rel_tokens |= %w[noopener noreferrer]
      a["rel"] = rel_tokens.join(" ")
    end

    doc.to_html.html_safe
  end

  def reactions_for_message(message)
    message.reactions_grouped_by_emoji
  end


  def user_reacted?(message, user, emoji)
    message.reactions.exists?(user: user, emoji: emoji)
  end

  def top_reactions_for_message(message, limit = 5)
    grouped = reactions_for_message(message)
    grouped.sort_by { |r| -r[:count] }.first(limit)
  end

  # Refresh R2 presigned URL if the current URL is an R2 URL
  # This ensures expired presigned URLs are replaced with fresh ones
  def refresh_r2_url_if_needed(url:, sgid:, organization: nil)
    return nil unless url.present?
    return nil unless url.include?("r2.cloudflarestorage.com") || url.include?("cloudflarestorage.com")

    blob = nil

    # Try to locate blob from SGID first (preferred method)
    if sgid.present?
      begin
        blob = GlobalID::Locator.locate_signed(sgid, for: "ActiveStorage::Blob")
      rescue StandardError => e
        Rails.logger.warn "Failed to locate blob from SGID: #{e.message}"
      end
    end

    # If no blob from SGID, try to extract blob key from URL
    # R2 URLs typically have the blob key in the path
    # Use provided organization or fall back to current_organization if available
    org = organization || (respond_to?(:current_organization) ? current_organization : nil)
    if blob.nil? && org
      blob_key = extract_blob_key_from_r2_url(url, org.id)
      if blob_key
        blob = ActiveStorage::Blob.find_by(key: blob_key)
      end
    end

    # Generate fresh presigned URL if we found the blob
    if blob
      result = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: false, use_cache: false)
      return result[:url] if result&.dig(:url)
    end

    nil
  end

  # Extract blob key from R2 URL
  # R2 URLs typically look like: https://<account>.r2.cloudflarestorage.com/<bucket>/<key>
  def extract_blob_key_from_r2_url(url, organization_id)
    return nil unless url.present? && organization_id

    # Try to match the blob key pattern: {organization_id}/files/{random_id}.{ext}
    # The key should be in the URL path after the bucket name
    uri = URI.parse(url) rescue nil
    return nil unless uri

    # Extract path and look for the organization prefix
    path = uri.path.to_s
    # Remove leading slash and bucket name if present
    # Path might be: /bucket-name/{organization_id}/files/...
    # or just: /{organization_id}/files/...
    path_parts = path.split("/").reject(&:blank?)

    # Find the index where organization_id appears
    org_index = path_parts.index(organization_id.to_s)
    return nil unless org_index

    # Reconstruct the key from organization_id onwards
    key_parts = path_parts[org_index..-1]
    return nil if key_parts.empty?

    key_parts.join("/")
  end
end
