# Message search is a case-insensitive substring match on plain_text
# (Message.matching_text), which no ordinary index can serve (PCORE-438).
# Message::TextSearchIndex has the details: an FTS5 trigram table on SQLite,
# pg_trgm on PostgreSQL. Building it reads every message once.
class AddTextSearchIndexToMessages < ActiveRecord::Migration[8.1]
  def up
    Message::TextSearchIndex.create(connection)
  end

  def down
    Message::TextSearchIndex.drop(connection)
  end
end
