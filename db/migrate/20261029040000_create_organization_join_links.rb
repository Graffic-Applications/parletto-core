# Shareable invite links (PCORE-231). Only the SHA-256 digest of the token is
# stored; the raw token is shown once, when the link is created.
class CreateOrganizationJoinLinks < ActiveRecord::Migration[8.1]
  def change
    create_table :organization_join_links do |t|
      t.references :organization, null: false, foreign_key: true
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :token_digest, null: false
      t.datetime :expires_at
      t.integer :max_uses
      t.integer :uses_count, null: false, default: 0
      t.datetime :revoked_at
      t.timestamps
    end
    add_index :organization_join_links, :token_digest, unique: true
  end
end
