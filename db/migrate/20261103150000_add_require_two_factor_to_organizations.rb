class AddRequireTwoFactorToOrganizations < ActiveRecord::Migration[8.1]
  def change
    # Members without two-factor sign-in must set it up before using the organization
    add_column :organizations, :require_two_factor, :boolean, default: false, null: false
  end
end
