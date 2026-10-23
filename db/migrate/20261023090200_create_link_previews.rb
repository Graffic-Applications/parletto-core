class CreateLinkPreviews < ActiveRecord::Migration[8.1]
  def change
    create_table :link_previews do |t|
      t.references :message, null: false, foreign_key: true, index: { unique: true }
      t.string :url, null: false
      t.string :title
      t.text :description
      t.string :image_url
      t.string :site_name
      t.datetime :fetched_at, null: false
      t.timestamps
    end
  end
end
