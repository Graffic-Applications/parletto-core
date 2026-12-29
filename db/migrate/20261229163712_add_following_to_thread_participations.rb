# Following a thread by hand (PCORE-858): null follows it by writing or
# being mentioned in it (Message.involving), true follows it without
# replying, false unfollowed it, until they reply or are mentioned again
class AddFollowingToThreadParticipations < ActiveRecord::Migration[8.1]
  def change
    add_column :thread_participations, :following, :boolean
  end
end
