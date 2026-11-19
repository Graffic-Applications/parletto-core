# The Slack channel id of a channel made by parletto:import:slack, so running
# the import again finds the channel after it was renamed
class AddImportRefToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :import_ref, :string
  end
end
