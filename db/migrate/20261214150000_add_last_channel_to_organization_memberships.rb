class AddLastChannelToOrganizationMemberships < ActiveRecord::Migration[8.1]
  def change
    # The channel or DM the member last opened in the organization, which
    # switching to it opens again (PCORE-619). The foreign key empties it
    # when the channel row goes, even from an older release after a rollback.
    add_reference :organization_memberships, :last_channel, foreign_key: { to_table: :channels, on_delete: :nullify }
  end
end
