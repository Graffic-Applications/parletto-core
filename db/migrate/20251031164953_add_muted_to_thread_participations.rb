class AddMutedToThreadParticipations < ActiveRecord::Migration[8.1]
  def change
    add_column :thread_participations, :muted, :boolean, default: false, null: false
  end
end
