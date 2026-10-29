# Owners pick how long messages are kept (PCORE-249). Null keeps them forever.
class AddMessageRetentionDaysToOrganizations < ActiveRecord::Migration[8.1]
  def change
    add_column :organizations, :message_retention_days, :integer
  end
end
