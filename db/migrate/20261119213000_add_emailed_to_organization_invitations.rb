# Whether the invitation email went out, so the members page does not say
# "Sent" for an invitation made without SMTP. Null for invitations made before
# this was recorded.
class AddEmailedToOrganizationInvitations < ActiveRecord::Migration[8.1]
  def change
    add_column :organization_invitations, :emailed, :boolean
  end
end
