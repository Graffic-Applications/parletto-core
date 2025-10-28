class MakeOrganizationIdNotNullInChatRooms < ActiveRecord::Migration[8.1]
  def change
    change_column_null :chat_rooms, :organization_id, false
  end
end
