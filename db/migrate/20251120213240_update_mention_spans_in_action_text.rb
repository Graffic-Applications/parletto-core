class UpdateMentionSpansInActionText < ActiveRecord::Migration[8.1]
  def up
    # Find all action_text_rich_texts records that contain <span>@ or <span style="...">@
    # and replace with <span class="mention">@ (removing style attributes)
    ActionText::RichText.where("body LIKE ? OR body LIKE ?", "%<span>@%", "%<span style%>@%").find_each do |rich_text|
      # Get the raw body string from the database column before type casting
      body_string = rich_text.read_attribute_before_type_cast(:body)
      next if body_string.nil?

      # Convert to string if needed
      body_string = body_string.to_s

      # Match <span>@ or <span style="...">@ and replace with <span class="mention">@
      updated_body = body_string.gsub(/<span(\s+style="[^"]*")?>@/, '<span class="mention">@')
      rich_text.update_column(:body, updated_body) if updated_body != body_string
    end
  end

  def down
    # Reverse the migration: replace <span class="mention">@ with <span>@
    ActionText::RichText.where("body LIKE ?", '%<span class="mention">@%').find_each do |rich_text|
      # Get the raw body string from the database column before type casting
      body_string = rich_text.read_attribute_before_type_cast(:body)
      next if body_string.nil?

      # Convert to string if needed
      body_string = body_string.to_s

      updated_body = body_string.gsub(/<span class="mention">@/, '<span>@')
      rich_text.update_column(:body, updated_body) if updated_body != body_string
    end
  end
end
