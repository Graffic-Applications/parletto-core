class AddLinkPreviewSwitches < ActiveRecord::Migration[8.1]
  def change
    # The link whose preview the author removed (Slack's ×). LinkPreviewJob
    # doesn't unfurl it again; an edit to another link gets a preview.
    add_column :messages, :link_preview_removed_url, :string, limit: 2048

    # Owners turn link previews off for the whole organization in
    # Settings → Details: none are fetched and existing ones are hidden.
    add_column :organizations, :link_previews_enabled, :boolean, default: true, null: false
  end
end
