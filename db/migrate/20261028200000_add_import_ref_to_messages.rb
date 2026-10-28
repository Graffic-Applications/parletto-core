# PCORE-208: the Slack `ts` of an imported message, so importing the same
# export again finds the messages it already created.
class AddImportRefToMessages < ActiveRecord::Migration[8.1]
  def change
    add_column :messages, :import_ref, :string
    add_index :messages, [ :channel_id, :import_ref ], unique: true, where: "import_ref IS NOT NULL"
  end
end
