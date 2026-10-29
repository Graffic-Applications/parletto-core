# The owner dismissed the dashboard's "Get started" card in this organization (PCORE-245).
class AddGetStartedDismissedAtToOrganizationMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :organization_memberships, :get_started_dismissed_at, :datetime
  end
end
