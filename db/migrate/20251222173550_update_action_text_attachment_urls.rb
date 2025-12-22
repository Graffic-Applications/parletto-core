class UpdateActionTextAttachmentUrls < ActiveRecord::Migration[8.1]
  def up
    cdn_host = Rails.application.credentials.dig(:asset_cookie, :cdn_host)

    if cdn_host.blank?
      say "WARNING: asset_cookie.cdn_host not configured. Skipping URL migration."
      return
    end

    # Pattern to match old R2 URLs in action-text-attachment tags
    # Matches: url="https://[account-id].r2.cloudflarestorage.com/[env]-organizations/[id]/files/[filename]?[query]"
    # or: url="https://[account-id].r2.cloudflarestorage.com/[env]-users/[id]/files/[filename]?[query]"
    # Handles both regular & and HTML-encoded &amp; in query strings (query is discarded anyway)
    old_url_pattern = %r{
      (url|href)="https://[^/]+\.r2\.cloudflarestorage\.com/
      (?:[^-/]+-)?(organizations|users)/
      (\d+)/
      files/
      ([^?"]+)
      (?:\?[^"]*)?
      "
    }x

    updated_count = 0

    ActionText::RichText.where("body LIKE ?", "%r2.cloudflarestorage.com%").find_each do |rich_text|
      # Get the raw body string from the database column before type casting
      body_string = rich_text.read_attribute_before_type_cast(:body)
      next if body_string.nil?

      # Convert to string if needed
      body_string = body_string.to_s
      original_body = body_string.dup

      # Replace old URLs with new CDN URLs
      body_string = body_string.gsub(old_url_pattern) do |match|
        attr_name = $1  # url or href
        resource_type = $2  # organizations or users
        resource_id = $3  # ID
        filename = $4  # filename

        # Build new URL: https://[cdn_host]/[organizations|users]/[id]/files/[filename]
        new_url = "https://#{cdn_host}/#{resource_type}/#{resource_id}/files/#{filename}"
        "#{attr_name}=\"#{new_url}\""
      end

      if body_string != original_body
        rich_text.update_column(:body, body_string)
        updated_count += 1
      end
    end

    say "Updated #{updated_count} action_text_rich_texts records with new CDN URLs"
  end

  def down
    # Reverse migration: convert new CDN URLs back to old R2 format
    # This is complex because we don't have the original account-id or environment
    # We'll skip the reverse migration and log a warning
    say "WARNING: Reverse migration not implemented. Old R2 URLs cannot be restored automatically."
  end
end
