# Local time in the user popover (PCORE-240). An IANA name such as
# "Europe/Berlin"; null until the browser reports one.
class AddTimeZoneToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :time_zone, :string
  end
end
