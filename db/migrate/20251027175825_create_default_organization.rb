class CreateDefaultOrganization < ActiveRecord::Migration[8.1]
  def up
    # Create a default organization
    default_org = Organization.create!(
      name: "Default Organization",
      slug: "default-organization"
    )

    # Assign all existing users to this organization as owners
    User.find_each do |user|
      default_org.organization_memberships.create!(user: user, role: 'owner')
    end

    # Assign all existing chat rooms to this organization
    ChatRoom.where(organization_id: nil).update_all(organization_id: default_org.id)
  end

  def down
    # Remove organization_id from chat rooms
    ChatRoom.update_all(organization_id: nil)

    # Delete organization memberships
    OrganizationMembership.delete_all

    # Delete the default organization
    Organization.find_by(slug: "default-organization")&.destroy
  end
end
