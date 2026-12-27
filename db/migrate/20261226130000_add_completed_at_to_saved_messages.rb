# A saved message checked off as done (PCORE-817), as Slack's "Later":
# it moves from the Saved page's In progress tab to Completed. Null while
# in progress. No backfill: every existing save stays in progress.
class AddCompletedAtToSavedMessages < ActiveRecord::Migration[8.1]
  def change
    add_column :saved_messages, :completed_at, :datetime
  end
end
