module MessagesHelper
  include ActionView::Helpers::NumberHelper

  def highlight_mentions(content, organization: nil, message: nil)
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
        mention_content = element[:content] || element["content"]

        # Check if this is a mention attachment
        if content_type.to_s == "text/x-mention" && mention_content.present?
          # Replace the element with the mention content directly
          element.replace(mention_content)
          next
        end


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
        # MP3, OGG, WAV, and AAC are widely supported. Voice clips are WebM
        # (Chrome, Firefox) or MP4 (Safari), stored as recorded; a
        # "; codecs=opus" parameter doesn't change the container.
        web_audio_types = [ "audio/mpeg", "audio/mp3", "audio/ogg", "audio/wav", "audio/wave", "audio/aac", "audio/webm", "audio/mp4", "audio/x-m4a" ]
        is_web_audio = is_audio && web_audio_types.include?(content_type.to_s.split(";").first.to_s.strip.downcase)

        # Create the rendered attachment HTML (matching the _attachment.html.erb partial)
        # Escape values for JSON and HTML
        escaped_filename = ERB::Util.html_escape(filename)
        escaped_content_type = ERB::Util.html_escape(content_type)
        escaped_url = ERB::Util.html_escape(url)
        # What a click opens: see attachment_link_url
        escaped_link_url = ERB::Util.html_escape(attachment_link_url(url))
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
              <a href="#{escaped_link_url}" target="_blank" class="flex items-center gap-2 text-decoration-none attachment__fallback attachment-link"#{link_sgid_attr}>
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
                  <a href="#{escaped_link_url}" target="_blank" class="text-parletto-plum hover:text-parletto-plum/90 underline"#{link_sgid_attr}>Download video</a>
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
                  <a href="#{escaped_link_url}" target="_blank" class="text-parletto-plum hover:text-parletto-plum/90 underline"#{link_sgid_attr}>Download audio</a>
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
              <a href="#{escaped_link_url}" target="_blank" class="flex items-center gap-2 text-decoration-none attachment-link"#{link_sgid_attr}>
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

    # Typed text gets a chip only where MentionParserService makes a Mention:
    # @channel and @here, and an organization's user group
    # handle, never in a DM. Any other @word (an email address, a name not
    # picked from the suggestions) stays plain text. Mention chips from an
    # attachment or a bot's span.mention are already in place. Text nodes
    # are collected first because they're replaced
    text_nodes_to_process = []
    doc.traverse do |node|
      next unless node.text?
      next if node.ancestors.any? { |ancestor| ancestor.element? && ancestor["class"]&.include?("mention") }
      text_nodes_to_process << node if node.content.match?(UserGroup::HANDLE_PATTERN)
    end
    # The message's channel is read only for a candidate, so a page of
    # messages doesn't load each one's
    text_nodes_to_process = [] if text_nodes_to_process.any? && message&.channel&.dm?

    handles = text_nodes_to_process.flat_map { |node| node.content.scan(UserGroup::HANDLE_PATTERN).flatten.map(&:downcase) }
    group_handles = handles.uniq - MentionParserService::KEYWORDS
    groups = organization && group_handles.any? ? organization.user_groups.where(handle: group_handles).pluck(:handle) : []
    chipped = MentionParserService::KEYWORDS + groups

    text_nodes_to_process.each do |node|
      text = node.content
      new_content = +""
      last = 0
      text.scan(UserGroup::HANDLE_PATTERN) do
        match = Regexp.last_match
        next unless chipped.include?(match[1].downcase)

        # Escaped: the text may hold a "<" typed as text
        new_content << ERB::Util.html_escape(text[last...match.begin(0)])
        new_content << %(<span class="mention">#{ERB::Util.html_escape(match[0])}</span>)
        last = match.end(0)
      end
      next if last.zero?

      new_content << ERB::Util.html_escape(text[last..])
      fragment = Nokogiri::HTML::DocumentFragment.parse(new_content)
      fragment.children.reverse.each do |child|
        node.add_next_sibling(child)
      end
      node.remove
    end

    # Mark @channel and @here, so they can be told apart from a person
    doc.css("span.mention").each do |span|
      keyword = span.text.strip[/\A@(channel|here)(?![\w-])/i, 1]
      span["data-mention-keyword"] = keyword.downcase if keyword
    end

    # And user group handles
    if organization
      spans = doc.css("span.mention").filter_map do |span|
        # The whole mention, bar trailing punctuation: "@Ana Smith" is a person
        handle = span.text.strip[/\A@([a-z0-9][a-z0-9_-]*)[^\w\s-]*\z/i, 1]
        [ span, handle.downcase ] if handle
      end
      groups = spans.empty? ? [] : organization.user_groups.where(handle: spans.map(&:last)).pluck(:handle)
      spans.each { |span, handle| span["data-mention-group"] = handle if groups.include?(handle) }
    end

    link_bare_urls(doc)

    # Ensure links in message content open in a new tab.
    # This affects both channel view and thread panel since they render the same HTML.
    doc.css("a[href]").each do |a|
      href = a["href"].to_s
      next if href.blank?
      next if href.start_with?("#")
      next if href.downcase.start_with?("javascript:")
      # A page of the app, as Parletto's welcome DM links (WelcomeCopy),
      # opens in place: a new tab in the phone app would be a browser
      # without the session
      next if href.start_with?("/") && !href.start_with?("//")

      a["target"] = "_blank"

      # Ensure rel contains noopener + noreferrer for security.
      rel_tokens = a["rel"].to_s.split(/\s+/).reject(&:blank?)
      rel_tokens |= %w[noopener noreferrer]
      a["rel"] = rel_tokens.join(" ")
    end

    doc.to_html.html_safe
  end

  # A URL typed as text: http(s):// or "www.", at the start of a word
  BARE_URL_IN_TEXT = %r{(?<![\w@/.-])(?:https?://|www\.)[^\s<>"`]+}i
  # The whole token must have a dotted host, as the composer's isBareUrl
  BARE_URL = %r{\A(?:https?://|www\.)[^\s/?#.]+(?:\.[^\s/?#.]+)+(?:[/?#]\S*)?\z}i
  # Sentence punctuation that usually ends the sentence, not the URL
  BARE_URL_TRAILING_PUNCTUATION = /[.,;:!?'"]+\z/
  # Text inside these stays as typed
  BARE_URL_SKIPPED_ELEMENTS = %w[a code pre figure action-text-attachment script style].freeze

  # The bare URLs in a message's text become links, however they were
  # entered (PCORE-779). The composer links a URL only on paste or when a
  # space or Enter follows it, so one sent with the Send button, or typed on
  # a phone keyboard that sends no key, was stored as plain text. Doing it
  # here covers every client and the messages already sent. Text in a link,
  # code or a mention chip is left alone; trailing punctuation and an
  # unbalanced ")" stay outside the link, as in the composer.
  def link_bare_urls(doc)
    nodes = []
    doc.traverse do |node|
      next unless node.text? && node.content.match?(BARE_URL_IN_TEXT)
      next if node.ancestors.any? do |ancestor|
        ancestor.element? && (BARE_URL_SKIPPED_ELEMENTS.include?(ancestor.name) || ancestor["class"].to_s.split.include?("mention"))
      end
      nodes << node
    end

    nodes.each do |node|
      text = node.content
      pieces = []
      last = 0
      text.to_enum(:scan, BARE_URL_IN_TEXT).each do
        match = Regexp.last_match
        url = trim_bare_url(match[0])
        next unless url.match?(BARE_URL)

        start = match.begin(0)
        pieces << Nokogiri::XML::Text.new(text[last...start], doc.document) if start > last
        link = Nokogiri::XML::Node.new("a", doc.document)
        link["href"] = url.match?(%r{\Ahttps?://}i) ? url : "https://#{url}"
        link.content = url
        pieces << link
        last = start + url.length
      end
      next if pieces.empty?

      pieces << Nokogiri::XML::Text.new(text[last..], doc.document) if last < text.length
      pieces.each { |piece| node.add_previous_sibling(piece) }
      node.remove
    end
  end

  def trim_bare_url(url)
    url = url.sub(BARE_URL_TRAILING_PUNCTUATION, "")
    url = url.delete_suffix(")").sub(BARE_URL_TRAILING_PUNCTUATION, "") while url.end_with?(")") && url.count(")") > url.count("(")
    url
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

  ATTACHMENT_CDN_KEY = %r{\A/(organizations/\d+/files/[^/]+)\z}

  # Where clicking an attachment goes. Images, video and audio still load from
  # the assets CDN, inside the app. A click opens a new tab, which in the
  # Android and iOS apps is a Custom Tab or Safari sheet without the web view's
  # parletto_assets cookie, so the CDN answered "Unauthorized" (PCORE-608). The
  # app URL checks the session instead (UploadsController), then redirects to a
  # short-lived signed URL that opens anywhere.
  def attachment_link_url(url)
    cdn_host = AssetCookieService.cdn_host
    return url if cdn_host.blank?

    uri = URI.parse(url.to_s)
    return url unless uri.host == cdn_host && (key = uri.path[ATTACHMENT_CDN_KEY, 1])

    PresignedUrlService.generate_app_url(key: key)
  rescue URI::InvalidURIError
    url
  end
end
