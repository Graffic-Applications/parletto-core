# Owners can invite someone straight in as a guest to chosen channels (PCORE-264)
class AddRoleAndChannelIdsToOrganizationInvitations < ActiveRecord::Migration[8.1]
  def change
    add_column :organization_invitations, :role, :string, null: false, default: "member"
    add_column :organization_invitations, :channel_ids, :json, null: false, default: []
  end
end
