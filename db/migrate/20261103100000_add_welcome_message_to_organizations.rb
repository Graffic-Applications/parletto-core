class AddWelcomeMessageToOrganizations < ActiveRecord::Migration[8.1]
  def change
    # Shown once to people who join the organization (PCORE-259); blank is off
    add_column :organizations, :welcome_message, :text
    # When the message was last turned on, so people who were already members don't get it
    add_column :organizations, :welcome_message_set_at, :datetime
    add_column :organization_memberships, :welcome_message_dismissed_at, :datetime
  end
end
