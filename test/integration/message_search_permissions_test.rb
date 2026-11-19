require "test_helper"

# Search must never return a message from a channel or DM the user can't read
# (PCORE-515). One organization holds every kind of place a match could hide,
# and each test runs a search through a different path of Message.search: the
# text index, the per-channel merge for a common term, each filter, and the
# in-channel endpoint. Every message says "orbit" plus a word naming its place.
class MessageSearchPermissionsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("search-perm-me@example.com", "Perm Me")
    @other = create_user("search-perm-other@example.com", "Perm Other")
    @third = create_user("search-perm-third@example.com", "Perm Third")
    @organization = create_organization("Search Perm Org")
    [ @other, @third ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }

    @visible = {}
    @hidden = {}
    log_in_as @user

    mine = channel("perm-mine", members: [ @user, @other ])
    @visible[:public_root] = say(mine, "public")
    @visible[:public_reply] = say(mine, "publicreply", thread_root: @visible[:public_root])
    @visible[:private] = say(channel("perm-my-private", kind: :private_channel, members: [ @user, @other ]), "myprivate")
    my_dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @visible[:dm_root] = say(my_dm, "mydm")
    @visible[:dm_reply] = say(my_dm, "mydmreply", thread_root: @visible[:dm_root], user: @user)
    archived = channel("perm-archived", members: [ @user, @other ])
    @visible[:archived] = say(archived, "archivedmine")
    archived.update!(archived_at: Time.current)

    secret = channel("perm-secret", kind: :private_channel, members: [ @other, @third ])
    @hidden[:private_root] = say(secret, "secret")
    @hidden[:private_reply] = say(secret, "secretreply", thread_root: @hidden[:private_root], user: @third)
    their_dm = Channel.find_or_create_dm([ @other.id, @third.id ], @organization)
    @hidden[:dm_root] = say(their_dm, "theirdm")
    @hidden[:dm_reply] = say(their_dm, "theirdmreply", thread_root: @hidden[:dm_root], user: @third)
    @hidden[:unjoined] = say(channel("perm-unjoined", members: [ @other ]), "unjoined")
    left = channel("perm-left", members: [ @user, @other ])
    @hidden[:left] = say(left, "left")
    left_archived = channel("perm-left-archived", members: [ @user, @other ])
    @hidden[:left_archived] = say(left_archived, "leftarchived")
    [ left, left_archived ].each do |c|
      delete "/api/v1/channels/#{c.id}/leave", as: :json
      assert_response :success
    end
    left_archived.update!(archived_at: Time.current)
    @hidden[:deleted] = say(mine, "deleted").tap { |m| m.update_columns(deleted_at: Time.current) }
    gone = channel("perm-gone", members: [ @user, @other ])
    @hidden[:deleted_channel] = say(gone, "gonechannel")
    gone.update_columns(deleted_at: Time.current)

    elsewhere_org = Organization.create!(name: "Search Perm Elsewhere")
    @created_objects << elsewhere_org
    [ @user, @other ].each { |u| OrganizationMembership.create!(user: u, organization: elsewhere_org, role: "member") }
    elsewhere = Channel.create!(name: "perm-elsewhere", organization: elsewhere_org, created_by: @user)
    [ @user, @other ].each { |u| ChannelMembership.create!(user: u, channel: elsewhere) }
    @hidden[:other_org] = say(elsewhere, "otherorg")

    @readable = Message.searchable_channels(user: @user, organization: @organization).ids
  end

  def channel(name, members:, kind: :public_channel)
    Channel.create!(name: name, organization: @organization, kind: kind, created_by: members.first).tap do |c|
      @created_objects << c
      members.each { |u| ChannelMembership.find_or_create_by!(user: u, channel: c) }
    end
  end

  def say(channel, word, user: @other, **attrs)
    Message.create!(user: user, channel: channel, content: "<div>Orbit #{word} notes</div>", **attrs)
  end

  def search(query)
    get api_v1_message_search_path(q: query), as: :json
    assert_response :success
    response.parsed_body["messages"]
  end

  # No result from outside the user's channels, and none of the hidden messages
  def assert_no_leak(results)
    ids = results.map { |r| r["id"] }
    assert_empty ids & @hidden.values.map(&:id), "hidden messages leaked: #{(@hidden.select { |_, m| ids.include?(m.id) }).keys}"
    assert_empty results.map { |r| r.dig("channel", "id") } - @readable
  end

  test "the text index finds every readable match and nothing else" do
    results = search("orbit")

    assert_no_leak(results)
    assert_equal @visible.values.map(&:id).sort, results.map { |r| r["id"] }.sort
  end

  test "each hidden message's own word finds nothing, root or thread reply" do
    %w[secret secretreply theirdm theirdmreply unjoined left leftarchived deleted gonechannel otherorg].each do |word|
      assert_empty search("orbit #{word}"), word
    end
  end

  test "the per-channel merge for a common term finds the same" do
    Message.stub(:common_term?, true) do
      results = search("orbit")

      assert_no_leak(results)
      assert_equal @visible.values.map(&:id).sort, results.map { |r| r["id"] }.sort
    end
  end

  test "a term under 3 characters, which skips the index, finds the same" do
    results = search("rb")

    assert_no_leak(results)
    assert_equal @visible.values.map(&:id).sort, results.map { |r| r["id"] }.sort
  end

  test "naming a channel the user can't read finds nothing" do
    %w[perm-secret perm-unjoined perm-left perm-left-archived perm-gone perm-elsewhere].each do |name|
      assert_empty search("in:##{name} orbit"), name
      assert_empty search("in:##{name}"), name
    end
  end

  test "in:@ never reaches a DM between other people" do
    assert_empty search("in:@\"Perm Third\" orbit")
    assert_equal [ @visible[:dm_reply].id, @visible[:dm_root].id ], search("in:@\"Perm Other\" orbit").map { |r| r["id"] }
  end

  test "from:, dates and filters alone stay inside the user's channels" do
    [ "from:\"Perm Third\" orbit", "from:\"Perm Third\"", "from:perm", "from:perm orbit",
      "after:#{Date.yesterday.iso8601}", "before:#{Date.tomorrow.iso8601} orbit" ].each do |query|
      assert_no_leak(search(query))
    end
    assert_empty search("from:\"Perm Third\"")
  end

  test "the in-channel search refuses a channel the user can't read" do
    @hidden.values_at(:private_root, :dm_root, :unjoined, :left, :left_archived, :deleted_channel, :other_org).each do |message|
      get "/api/v1/channels/#{message.channel_id}/messages/search?q=orbit", as: :json
      assert_not response.successful? && response.parsed_body["messages"].present?,
        "#{message.channel.name || "dm"}: HTTP #{response.status} #{response.body.first(200)}"
    end
  end

  test "thread replies link to their thread" do
    results = search("orbit publicreply")

    assert_equal [ @visible[:public_reply].id ], results.map { |r| r["id"] }
    assert_equal @visible[:public_root].id, results.first["thread_root_id"]
  end

  test "an edited message is found by its new words, not its old ones" do
    patch "/api/v1/channels/#{@visible[:dm_reply].channel_id}/messages/#{@visible[:dm_reply].id}",
      params: { message: { content: "Orbit rewritten notes" } }, as: :json
    assert_response :success

    assert_equal [ @visible[:dm_reply].id ], search("rewritten").map { |r| r["id"] }
    assert_empty search("mydmreply")
  end

  test "a person who leaves a channel loses its matches at once, and one who joins gains them" do
    delete "/api/v1/channels/#{@visible[:public_root].channel_id}/leave", as: :json
    assert_response :success
    assert_empty search("orbit public")

    post "/api/v1/channels/#{@hidden[:unjoined].channel_id}/join", as: :json
    assert_response :success
    assert_equal [ @hidden[:unjoined].id ], search("orbit unjoined").map { |r| r["id"] }
  end
end
