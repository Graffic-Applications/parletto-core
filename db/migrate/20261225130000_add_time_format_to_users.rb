# 12-hour or 24-hour times in the app (PCORE-724); null follows the
# device's locale
class AddTimeFormatToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :time_format, :string
  end
end
