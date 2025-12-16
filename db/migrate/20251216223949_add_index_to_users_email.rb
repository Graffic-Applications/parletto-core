class AddIndexToUsersEmail < ActiveRecord::Migration[8.1]
  def change
    # Add unique index on email for:
    # 1. Performance: email is queried on every authentication attempt
    # 2. Data integrity: enforce uniqueness at database level (complements model validation)
    add_index :users, :email, unique: true
  end
end
