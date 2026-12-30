require "test_helper"

# GET /api/v1/threads lists the threads of the current organization the user
# started, replied to or is mentioned in, in channels they are still a member
# of, newest reply first, with new replies since they last opened it.
class ThreadsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("threads-api-me@example.com", "Threads Me")
    @other = create_user("threads-api-other@example.com", "Threads Other")
    @organization = create_organization("Threads Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @alpha = joined_channel("threads-alpha")
    @beta = joined_channel("threads-beta")
    log_in_as @user
  end

  def joined_channel(name)
    channel = create_channel(name)
    ChannelMembership.find_or_create_by!(user: @user, channel: channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: channel)
    channel
  end

  # Through the services, as the app does, so participations and counts are real
  def root_in(channel, text, user: @other, at: 2.hours.ago)
    travel_to(at) do
      MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user, channel: channel,
        organization: @organization).tap { |message| assert message.persisted?, message.errors.full_messages.inspect }
    end
  end

  def reply(root, text, user: @other, at: Time.current, also_in_channel: false)
    travel_to(at) do
      message = Message.new(content: "<div>#{text}</div>", also_in_channel: also_in_channel)
      result = ThreadReplyService.create(message: message, user: user, channel: root.channel,
        root_message: root, organization: @organization)
      assert result.success, result.errors.inspect
      message
    end
  end

  def list(page: nil)
    get "/api/v1/threads", params: { page: page }.compact, as: :json
    assert_response :success
    response.parsed_body
  end

  def unread_threads
    get "/api/v1/threads/unread", as: :json
    assert_response :success
    response.parsed_body["unread_threads"]
  end

  test "lists threads started or replied to, newest reply first, with the last reply" do
    mine = root_in(@alpha, "My question", user: @user)
    reply(mine, "An answer", at: 1.hour.ago)
    theirs = root_in(@beta, "Their topic")
    reply(theirs, "I chime in", user: @user, at: 50.minutes.ago)
    last = reply(theirs, "Latest word", at: 30.minutes.ago, also_in_channel: true)
    untouched = root_in(@alpha, "Not mine")
    reply(untouched, "Others talk")

    threads = list["threads"]

    assert_equal [ theirs.id, mine.id ], threads.map { |t| t["id"] }
    first = threads.first
    assert_equal({ "id" => @beta.id, "name" => "threads-beta", "kind" => "public_channel" }, first["channel"])
    assert_equal "Their topic", first.dig("root", "excerpt")
    assert_equal last.id, first.dig("last_reply", "id")
    assert_equal "Latest word", first.dig("last_reply", "excerpt")
    assert_equal "Threads Other", first.dig("last_reply", "user", "name")
    assert_equal 2, first["reply_count"]
    assert_equal false, list["has_more"]
  end

  test "counts new replies from others since the thread was last opened" do
    root = root_in(@alpha, "Question", user: @user)
    reply(root, "One", at: 1.hour.ago)
    reply(root, "Two", at: 30.minutes.ago)

    assert_equal 2, list["threads"].first["new_reply_count"]
    assert_equal 1, unread_threads

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_response :success
    assert_equal 0, list["threads"].first["new_reply_count"]
    assert_equal 0, unread_threads

    reply(root, "My own follow-up", user: @user)
    assert_equal 0, list["threads"].first["new_reply_count"], "own replies are not new"
    reply(root, "Three")
    assert_equal 1, list["threads"].first["new_reply_count"]
  end

  def thread_read(root)
    get "/api/v1/channels/#{root.channel_id}/messages/#{root.id}/thread", as: :json
    assert_response :success
    response.parsed_body
  end

  def mark_read(root, at:)
    travel_to(at) { post "/api/v1/channels/#{root.channel_id}/messages/#{root.id}/mark_read", as: :json }
    assert_response :success
  end

  def parent_new_count(root)
    get "/api/v1/channels/#{root.channel_id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].find { |m| m["id"] == root.id }["thread_unread_count"]
  end

  test "the thread read says where the New divider goes, as it was before the panel marks it read" do
    root = root_in(@alpha, "Question", user: @user)
    reply(root, "Seen", at: 1.hour.ago)
    mark_read(root, at: 30.minutes.ago)
    reply(root, "My own", user: @user, at: 20.minutes.ago)
    first_new = reply(root, "Not seen", at: 10.minutes.ago)
    reply(root, "Not seen either", at: 5.minutes.ago)

    assert_equal first_new.id, thread_read(root)["first_new_reply_id"]

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_nil thread_read(root)["first_new_reply_id"]
  end

  # As in Slack: only a thread they follow (wrote or are mentioned in), as the Threads page
  # and its sidebar item, though every member has a participation
  test "a thread the user never wrote in shows no M new and no divider until they reply" do
    root = root_in(@alpha, "Their topic")
    reply(root, "Their reply", at: 1.hour.ago)
    assert_operator ThreadParticipation.find_by!(user: @user, root_message: root).unread_count, :>, 0

    assert_equal 0, parent_new_count(root)
    assert_nil thread_read(root)["first_new_reply_id"]
    assert_equal 0, unread_threads
    assert_empty list["threads"]

    reply(root, "Me too", user: @user, at: 30.minutes.ago)
    mark_read(root, at: 20.minutes.ago)
    answer = reply(root, "An answer", at: 10.minutes.ago)

    assert_equal 1, parent_new_count(root)
    assert_equal answer.id, thread_read(root)["first_new_reply_id"]
    assert_equal 1, unread_threads
    assert_equal [ 1 ], list["threads"].map { |t| t["new_reply_count"] }
  end

  # As in Slack, being mentioned in a thread follows it (PCORE-484)
  test "a thread the user is only mentioned in is listed, bold in the sidebar, with M new" do
    root = root_in(@alpha, "Their topic")
    reply(root, "Look <span>@#{@user.name}</span>", at: 1.hour.ago)

    assert_equal [ root.id ], list["threads"].map { |t| t["id"] }
    assert_equal [ 1 ], list["threads"].map { |t| t["new_reply_count"] }
    assert_equal 1, parent_new_count(root)
    get "/api/v1/threads/unread", as: :json
    assert_equal({ "unread_threads" => 1, "unread_mentions" => 1 }, response.parsed_body)
  end

  test "a mention in the root alone follows the thread" do
    root = root_in(@alpha, "Hey <span>@#{@user.name}</span>")
    reply(root, "Plain reply", at: 1.hour.ago)

    assert_equal [ [ root.id, 1 ] ], list["threads"].map { |t| [ t["id"], t["new_reply_count"] ] }
    assert_equal 1, parent_new_count(root)
    assert_equal 1, unread_threads
  end

  test "a deleted reply that mentioned the user leaves the thread unfollowed" do
    root = root_in(@alpha, "Their topic")
    mentioning = reply(root, "Look <span>@#{@user.name}</span>", at: 1.hour.ago)
    reply(root, "Another reply", at: 30.minutes.ago)
    mentioning.update!(deleted_at: Time.current)

    assert_empty list["threads"]
    assert_equal 0, unread_threads
    assert_equal 0, parent_new_count(root)
  end

  test "threads with new replies come first, each part newest reply first, across pages" do
    read_old = root_in(@alpha, "Read, older", user: @user)
    reply(read_old, "Seen", at: 40.minutes.ago)
    new_old = root_in(@alpha, "New, older", user: @user)
    reply(new_old, "Not seen", at: 30.minutes.ago)
    read_new = root_in(@beta, "Read, newest", user: @user)
    reply(read_new, "Seen too", at: 10.minutes.ago)
    new_new = root_in(@beta, "New, newer", user: @user)
    reply(new_new, "Not seen either", at: 20.minutes.ago)
    ThreadParticipation.where(user: @user, root_message: [ read_old, read_new ]).update_all(unread_count: 0)

    assert_equal [ new_new.id, new_old.id, read_new.id, read_old.id ], list["threads"].map { |t| t["id"] }

    stub_const(Api::V1::ThreadsController, :PER_PAGE, 3) do
      assert_equal [ new_new.id, new_old.id, read_new.id ], list["threads"].map { |t| t["id"] }
      assert_equal [ read_old.id ], list(page: 2)["threads"].map { |t| t["id"] }
    end
  end

  test "the sidebar count says how many new replies in those threads mention the user" do
    root = root_in(@alpha, "Mine", user: @user)
    reply(root, "Plain", at: 3.minutes.ago)
    reply(root, "Look <span>@#{@user.name}</span>", at: 2.minutes.ago)
    theirs = root_in(@beta, "Theirs")
    reply(theirs, "Me too", user: @user, at: 2.minutes.ago)
    reply(theirs, "And you <span>@#{@user.name}</span>", at: 1.minute.ago)

    get "/api/v1/threads/unread", as: :json
    assert_equal({ "unread_threads" => 2, "unread_mentions" => 2 }, response.parsed_body)

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    get "/api/v1/threads/unread", as: :json
    assert_equal({ "unread_threads" => 1, "unread_mentions" => 1 }, response.parsed_body)

    # Opening the channel leaves the thread unread
    @beta.channel_memberships.find_by!(user: @user).mark_as_read!
    get "/api/v1/threads/unread", as: :json
    assert_equal({ "unread_threads" => 1, "unread_mentions" => 1 }, response.parsed_body)
  end

  test "leaves out channels the user left, deleted channels and other organizations" do
    left = root_in(@alpha, "Left behind", user: @user)
    reply(left, "Reply")
    ChannelMembership.where(user: @user, channel: @alpha).destroy_all

    gone = root_in(@beta, "Deleted channel", user: @user)
    reply(gone, "Reply")
    @beta.update_columns(deleted_at: Time.current)

    other_org = Organization.create!(name: "Threads Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    elsewhere = Channel.create!(name: "elsewhere", organization: other_org, created_by: @user)
    @created_objects << elsewhere
    ChannelMembership.find_or_create_by!(user: @user, channel: elsewhere)
    root = Message.create!(user: @user, channel: elsewhere, content: "<div>Elsewhere</div>")
    Message.create!(user: @user, channel: elsewhere, thread_root: root, content: "<div>Reply</div>")

    assert_empty list["threads"]
    assert_equal 0, unread_threads
  end

  test "pages 30 threads at a time" do
    31.times do |i|
      root = root_in(@alpha, "Root #{i}", user: @user)
      Message.create!(user: @other, channel: @alpha, thread_root: root, content: "<div>Reply #{i}</div>",
        created_at: i.minutes.ago)
    end

    first = list
    assert_equal 30, first["threads"].size
    assert first["has_more"]
    assert_equal "Reply 0", first["threads"].first.dig("last_reply", "excerpt")

    second = list(page: 2)
    assert_equal [ "Reply 30" ], second["threads"].map { |t| t.dig("last_reply", "excerpt") }
    assert_equal false, second["has_more"]
  end

  test "a page is a fixed number of queries" do
    3.times do |i|
      root = root_in(@alpha, "Root #{i}", user: @user)
      reply(root, "Reply #{i}")
    end
    few = count_queries { list }
    assert_operator few, :>, 0

    6.times do |i|
      root = root_in(@beta, "More #{i}", user: @user)
      reply(root, "Reply #{i}", user: [ @other, @user ][i % 2])
    end
    assert_equal few, count_queries { list }
  end

  test "the sidebar dot is a fixed number of queries" do
    root = root_in(@alpha, "Mine", user: @user)
    reply(root, "New")
    assert_equal 1, unread_threads
    few = count_queries { unread_threads }

    4.times do |i|
      other_root = root_in(@beta, "Theirs #{i}")
      reply(other_root, "Me too #{i}", user: @user, at: 2.minutes.ago)
      reply(other_root, "New #{i}")
    end
    assert_equal 5, unread_threads
    assert_equal few, count_queries { unread_threads }
  end

  test "DM threads are named after the other person, the DM members loaded at once" do
    third = create_user("threads-api-third@example.com", "Threads Third")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    dm_reply = ->(dm_channel, text) do
      root = Message.create!(user: @user, channel: dm_channel, content: "<div>#{text}</div>", created_at: 1.hour.ago)
      Message.create!(user: @other, channel: dm_channel, thread_root: root, content: "<div>Reply</div>")
    end
    dm_reply.(dm, "In the DM")
    reply(root_in(@alpha, "In the channel", user: @user), "Channel reply", at: 1.minute.ago)
    # Read, so the threads are in newest-reply order
    ThreadParticipation.where(user: @user).update_all(unread_count: 0)

    names = list["threads"].map { |t| t.dig("channel", "name") }
    assert_equal [ "Threads Other", "threads-alpha" ], names
    few = count_queries { list }

    other_dm = Channel.find_or_create_dm([ @user.id, third.id ], @organization)
    @created_objects << other_dm
    dm_reply.(other_dm, "Another DM")
    assert_equal "Threads Third", list["threads"].first.dig("channel", "name")
    assert_equal few, count_queries { list }
  end

  # The Threads page's "Reply…" field, only where the thread takes replies
  test "says whether a thread takes replies: not in archived channels or Parletto's DM" do
    open = root_in(@alpha, "Open", user: @user)
    reply(open, "Yes", at: 3.minutes.ago)
    archived = root_in(@beta, "Archived", user: @user)
    reply(archived, "Before archiving", at: 2.minutes.ago)
    @beta.update!(archived_at: Time.current)
    system_dm = Channel.find_or_create_dm([ @user.id, SystemSender.user.id ], @organization)
    @created_objects << system_dm
    assert system_dm.system_dm?
    root = Message.create!(user: SystemSender.user, channel: system_dm, content: "<div>Welcome</div>",
      created_at: 1.hour.ago)
    Message.create!(user: @user, channel: system_dm, thread_root: root, content: "<div>Thanks</div>")

    open_by_root = list["threads"].to_h { |t| [ t["id"], t["replies_open"] ] }
    assert_equal({ open.id => true, archived.id => false, root.id => false }, open_by_root)
  end

  # The row menu's "Thread notifications" (PCORE-871), as the bell has it
  test "says whether the user muted each thread" do
    heard = root_in(@alpha, "Heard", user: @user)
    reply(heard, "Loud", at: 3.minutes.ago)
    hushed = root_in(@beta, "Hushed", user: @user)
    reply(hushed, "Quiet", at: 2.minutes.ago)
    patch "/api/v1/channels/#{@beta.id}/messages/#{hushed.id}/thread/mute", params: { muted: true }, as: :json
    assert_response :success
    followed = root_in(@alpha, "Followed")
    reply(followed, "Others talk", at: 1.minute.ago)
    ThreadParticipation.where(user: @user, root_message: followed).delete_all
    ThreadParticipation.create!(user: @user, root_message: followed, following: true)

    muted_by_root = list["threads"].to_h { |t| [ t["id"], t["muted"] ] }
    assert_equal({ heard.id => false, hushed.id => true, followed.id => false }, muted_by_root)
  end

  test "needs a login" do
    delete session_path
    get "/api/v1/threads", as: :json
    assert_response :unauthorized
  end

  private

  # Counts query-cache hits too: whether a preload hits the cache depends on
  # the adapter's bind order (PostgreSQL hits where SQLite misses), and a
  # cached N+1 still grows with the page.
  def count_queries
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    queries.size
  end
end
