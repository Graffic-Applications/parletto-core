class AddLastOrganizationToUsers < ActiveRecord::Migration[8.1]
  def change
    add_reference :users, :last_organization, null: true, index: true,
      foreign_key: { to_table: :organizations, on_delete: :nullify }
  end
end
