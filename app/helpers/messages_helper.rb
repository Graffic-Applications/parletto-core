module MessagesHelper
  def highlight_mentions(content)
    # Convert ActionText content to HTML and highlight @mentions
    html_content = content.to_s
    
    # Debug: log the content to see what we're working with
    Rails.logger.info "Highlighting mentions in content: #{html_content.inspect}"
    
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
end
