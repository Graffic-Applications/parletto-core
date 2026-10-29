class CreateSidebarSections < ActiveRecord::Migration[8.1]
  def change
    create_table :sidebar_sections do |t|
      t.references :user, null: false, foreign_key: true
      t.references :organization, null: false, foreign_key: true
      t.string :name, null: false
      t.integer :position, null: false, default: 0
      t.boolean :collapsed, null: false, default: false
      t.timestamps
    end
    add_index :sidebar_sections, [ :user_id, :organization_id, :position ]

    add_reference :channel_memberships, :sidebar_section, foreign_key: { on_delete: :nullify }
  end
end
