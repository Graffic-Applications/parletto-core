# Each step of the owner's "Get started" card, recorded when the card first
# shows it, with when its outcome happened, so where new organizations stall
# is one SELECT over this table.
class CreateOrganizationGetStartedSteps < ActiveRecord::Migration[8.1]
  def change
    create_table :organization_get_started_steps do |t|
      t.references :organization, null: false, foreign_key: true, index: false
      t.string :step, null: false
      t.datetime :completed_at
      t.datetime :created_at, null: false
    end
    add_index :organization_get_started_steps, [ :organization_id, :step ], unique: true,
      name: "index_organization_get_started_steps_on_organization_and_step"
  end
end
