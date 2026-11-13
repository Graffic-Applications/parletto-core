# Title ("Backend engineer") and pronouns on the user profile.
# Both optional; the model stores blanks as null.
class AddTitleAndPronounsToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :title, :string, limit: 80
    add_column :users, :pronouns, :string, limit: 30
  end
end
