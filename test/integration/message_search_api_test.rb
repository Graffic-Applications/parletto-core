require "test_helper"

# GET /api/v1/messages/search only returns messages from the
# channels and DMs the current user belongs to, in the current organization.
class MessageSearchApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("search-api-me@example.com", "Searcher Me")
    @other = create_user("search-api-other@example.com", "Searcher Other")
    @third = create_user("search-api-third@example.com", "Searcher Third")
    @organization = create_organization("Search Api Org")
    [ @other, @third ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
    @channel = create_channel("search-api-mine")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def send_message(channel, text, user: @other, **attrs)
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>", **attrs)
  end

  def search(query)
    get api_v1_message_search_path(q: query), as: :json
    assert_response :success
    response.parsed_body["messages"]
  end

  test "requires login" do
    delete session_path
    get api_v1_message_search_path(q: "x"), as: :json
    assert_not_equal 200, response.status
  end

  test "returns the channel, author, time, excerpt and thread root of each match" do
    root = send_message(@channel, "Launch plan for Friday")
    reply = send_message(@channel, "Launch moved to Monday", thread_root: root)

    results = search("launch")

    assert_equal [ reply.id, root.id ], results.map { |r| r["id"] }
    assert_equal root.id, results.first["thread_root_id"]
    assert_nil results.second["thread_root_id"]
    assert_equal "Launch plan for Friday", results.second["excerpt"]
    assert_equal({ "id" => @channel.id, "name" => "search-api-mine", "kind" => "public_channel" }, results.second["channel"])
    assert_equal({ "id" => @other.id, "name" => "Searcher Other", "photo_url" => nil }, results.second["user"])
    assert_equal [], results.second["files"]
    assert_equal root.created_at.iso8601, results.second["created_at"]
  end

  test "hides a private channel the user is not in" do
    secret = Channel.create!(name: "search-api-secret", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    send_message(secret, "launch codes")

    assert_empty search("launch")
  end

  test "hides a DM between other people, and shows the user's own DM by the other person's name" do
    theirs = Channel.find_or_create_dm([ @other.id, @third.id ], @organization)
    send_message(theirs, "launch gossip")
    mine = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    send_message(mine, "launch question")

    results = search("launch")

    assert_equal 1, results.size
    assert_equal({ "id" => mine.id, "name" => "Searcher Other", "kind" => "direct_message" }, results.first["channel"])
  end

  test "hides another organization's messages" do
    elsewhere_org = Organization.create!(name: "Search Api Elsewhere")
    @created_objects << elsewhere_org
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "search-api-elsewhere", organization: elsewhere_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: elsewhere)
    send_message(elsewhere, "launch elsewhere", user: @user)

    assert_empty search("launch")
  end

  test "hides deleted messages and deleted channels" do
    send_message(@channel, "launch deleted").update_columns(deleted_at: Time.current)
    gone = create_channel("search-api-gone")
    ChannelMembership.create!(user: @user, channel: gone)
    send_message(gone, "launch in deleted channel")
    gone.update_columns(deleted_at: Time.current)

    assert_empty search("launch")
  end

  test "treats % and _ as plain characters" do
    send_message(@channel, "nothing special here")
    hit = send_message(@channel, "at 50% now")

    assert_equal [ hit.id ], search("%").map { |r| r["id"] }
    assert_empty search("_")
  end

  test "a blank query returns nothing" do
    send_message(@channel, "anything")

    assert_empty search("   ")
  end

  test "parses only the first 200 characters of a query" do
    get api_v1_message_search_path(q: "#{"x" * 196} has:link"), as: :json
    assert_response :success
    assert_equal "#{"x" * 196} has", response.parsed_body["query"]
    assert_equal false, response.parsed_body.dig("filters", "has_link")
  end

  def search_page(query, before: nil, tz: nil)
    get api_v1_message_search_path(q: query, before: before, tz: tz), as: :json
    assert_response :success
    response.parsed_body
  end

  # Past the 50 newest matches, a before cursor pages through the rest.
  test "pages through 61 matches with a before cursor, with no duplicates or gaps" do
    base = 2.days.ago.change(usec: 0)
    # Twenty share one timestamp, and the page boundary falls among them, so the
    # order has to fall back to the id.
    hits = 61.times.map do |i|
      send_message(@channel, "standup note #{i}", created_at: i < 20 ? base : base + i.minutes)
    end
    expected = hits.sort_by { |m| [ m.created_at, m.id ] }.reverse.map(&:id)

    # A non-member's matches never show up on any page: a private channel and
    # a public one the user has not joined, both newer than every visible hit.
    secret = Channel.create!(name: "search-api-page-secret", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    unjoined = Channel.create!(name: "search-api-page-open", organization: @organization, created_by: @other)
    hidden = [ secret, unjoined ].flat_map do |channel|
      [ send_message(channel, "standup secret", created_at: base + 1.minute),
        send_message(channel, "standup secret", created_at: base + 2.hours) ]
    end.map(&:id)

    first = search_page("standup")
    assert_equal 50, first["messages"].length
    assert first["has_more"]
    assert first["next_before"].present?

    second = search_page("standup", before: first["next_before"])
    assert_equal 11, second["messages"].length
    assert_equal false, second["has_more"]
    assert_nil second["next_before"]

    ids = (first["messages"] + second["messages"]).map { |m| m["id"] }
    assert_equal expected, ids
    assert_empty ids & hidden
  end

  def join_channels(count, name: "merge")
    count.times.map do |i|
      create_channel("search-api-#{name}-#{i}").tap { |c| ChannelMembership.create!(user: @user, channel: c) }
    end
  end

  def common_terms(&block)
    Message.stub(:text_index_matches, Message::COMMON_TERM_MATCHES, &block)
  end

  # A common term walks each channel newest first and merges the pages
  # (Message.newest_per_channel); the pages must be the same as through the index
  test "pages a common term spread over several channels the same as a rare one" do
    channels = [ @channel ] + join_channels(3)
    base = 2.days.ago.change(usec: 0)
    hits = 61.times.map do |i|
      channel = i < 40 ? channels[0] : channels[1 + i % 3]
      send_message(channel, "standup note #{i}", created_at: i % 3 == 0 ? base : base + i.minutes)
    end
    expected = hits.sort_by { |m| [ m.created_at, m.id ] }.reverse.map(&:id)
    secret = Channel.create!(name: "search-api-merge-secret", organization: @organization, kind: :private_channel, created_by: @other)
    hidden = send_message(secret, "standup secret", created_at: base + 2.hours)

    common_terms do
      first = search_page("standup")
      assert_equal 50, first["messages"].length
      second = search_page("standup", before: first["next_before"])
      assert_equal false, second["has_more"]

      ids = (first["messages"] + second["messages"]).map { |m| m["id"] }
      assert_equal expected, ids
      assert_not_includes ids, hidden.id
    end
  end

  # Every query, cache hits included and with no warm-up request first: the
  # test query cache outlives a request, so skipping cached ones counts 0
  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  test "a common term's query count doesn't grow with the user's channels, DMs or its matches" do
    few = join_channels(1) + [ Channel.find_or_create_dm([ @user.id, @other.id ], @organization) ]
    few.each { |channel| 3.times { |i| send_message(channel, "deploy #{i}") } }
    few_count = common_terms { count_queries { search_page("deploy") } }

    many = join_channels(6, name: "many") +
      [ @third, create_user("search-api-fourth@example.com", "Searcher Fourth") ].map do |person|
        Channel.find_or_create_dm([ @user.id, person.id ], @organization)
      end
    many.each { |channel| 12.times { |i| send_message(channel, "deploy #{i}", user: @user) } }
    many_count = common_terms { count_queries { search_page("deploy") } }
    results = response.parsed_body["messages"]
    assert_equal 50, results.length
    assert_equal [ "Searcher Fourth", "Searcher Third" ],
      results.select { |r| r["channel"]["kind"] == "direct_message" }.map { |r| r["channel"]["name"] }.uniq.sort

    assert_equal few_count, many_count
  end

  test "a short result says there is nothing more" do
    send_message(@channel, "only launch")

    body = search_page("launch")

    assert_equal 1, body["messages"].length
    assert_equal false, body["has_more"]
    assert_nil body["next_before"]
  end

  test "rejects a malformed cursor" do
    [ "nope", "2026-10-23T10:00:00Z", "2026-10-23T10:00:00Z_abc", "not-a-time_12" ].each do |cursor|
      get api_v1_message_search_path(q: "launch", before: cursor), as: :json
      assert_response :bad_request, cursor
    end
  end

  test "an excerpt starts near a match deep in a long message" do
    send_message(@channel, "#{'filler ' * 60}needle at the end")

    excerpt = search("needle").first["excerpt"]

    assert excerpt.start_with?("…")
    assert_includes excerpt, "needle at the end"
  end

  test "returns the parsed filters next to the query" do
    hit = send_message(@channel, "deploy from the API")
    send_message(@channel, "deploy by me", user: @user)

    body = search_page(%(in:#SEARCH-API-MINE from:"searcher o" deploy))

    assert_equal %(in:#SEARCH-API-MINE from:"searcher o" deploy), body["query"]
    assert_equal({ "id" => @channel.id, "name" => "search-api-mine" }, body["filters"]["channel"])
    assert_equal "searcher o", body["filters"]["from"]
    assert_equal [ hit.id ], body["messages"].map { |r| r["id"] }
    assert_equal "deploy from the API", body["messages"].first["excerpt"]
  end

  NO_FILTERS = { "channel" => nil, "dm" => nil, "from" => nil, "before" => nil, "after" => nil, "on" => nil,
                 "during" => nil, "is_thread" => false, "has_link" => false, "has_file" => false, "has_image" => false,
                 "has_pin" => false, "has_reaction" => false }.freeze

  test "filters are empty without any, and for a blank query" do
    assert_equal NO_FILTERS, search_page("deploy")["filters"]
    assert_equal NO_FILTERS, search_page("  ")["filters"]
  end

  test "a channel the user can't search comes back with a null id and no results" do
    secret = Channel.create!(name: "search-api-hidden", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    send_message(secret, "deploy secret")

    body = search_page("in:search-api-hidden")

    assert_equal NO_FILTERS.merge("channel" => { "id" => nil, "name" => "search-api-hidden" }), body["filters"]
    assert_empty body["messages"]
  end

  test "the excerpt starts near the text match, not the filter" do
    send_message(@channel, "#{'filler ' * 60}needle at the end")

    excerpt = search("from:searcher needle").first["excerpt"]

    assert excerpt.start_with?("…")
    assert_includes excerpt, "needle at the end"
  end

  test "returns in:@, date and has:link filters, and applies them" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    hit = send_message(dm, "deploy https://example.com", created_at: Time.utc(2026, 10, 10, 12))
    send_message(dm, "deploy without a link", created_at: Time.utc(2026, 10, 10, 13))
    send_message(dm, "deploy https://example.com later", created_at: Time.utc(2026, 10, 20, 12))
    send_message(@channel, "deploy https://example.com in a channel", created_at: Time.utc(2026, 10, 10, 12))

    body = search_page(%(in:@"searcher o" after:2026-10-01 before:2026-10-15 has:link deploy))

    assert_equal NO_FILTERS.merge("dm" => "searcher o", "after" => "2026-10-01", "before" => "2026-10-15", "has_link" => true),
                 body["filters"]
    assert_equal [ hit.id ], body["messages"].map { |r| r["id"] }
  end

  def file_blob(filename, content_type, organization: @organization)
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: filename, content_type: content_type,
      key: "organizations/#{organization.id}/files/#{SecureRandom.alphanumeric(28)}#{File.extname(filename)}")
  end

  def send_files(channel, text, *blobs, user: @other, **attrs)
    embeds = blobs.map { |blob| %(<action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>) }
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>#{embeds.join}", **attrs)
  end

  test "has:file finds messages with any file, has:image those with an image" do
    image = send_files(@channel, "deploy screenshot", file_blob("shot.png", "image/png"))
    pdf = send_files(@channel, "deploy notes", file_blob("notes.pdf", "application/pdf"))
    both = send_files(@channel, "deploy both", file_blob("a.pdf", "application/pdf"), file_blob("b.jpg", "image/jpeg"))
    send_message(@channel, "deploy no files https://example.com")

    body = search_page("has:file deploy")
    assert_equal NO_FILTERS.merge("has_file" => true), body["filters"]
    assert_equal [ both.id, pdf.id, image.id ], body["messages"].map { |r| r["id"] }

    body = search_page("has:image")
    assert_equal NO_FILTERS.merge("has_image" => true), body["filters"]
    assert_equal [ both.id, image.id ], body["messages"].map { |r| r["id"] }
  end

  test "has:file and has:image combine with has:link, in: and from:" do
    other_channel = create_channel("search-api-other-files")
    ChannelMembership.create!(user: @user, channel: other_channel)
    ChannelMembership.create!(user: @third, channel: @channel)
    linked = send_files(@channel, "see https://example.com", file_blob("a.png", "image/png"))
    send_files(@channel, "no link", file_blob("b.png", "image/png"))
    send_message(@channel, "link only https://example.com")
    by_third = send_files(@channel, "from third", file_blob("c.txt", "text/plain"), user: @third)
    send_files(other_channel, "elsewhere", file_blob("d.png", "image/png"))

    assert_equal [ linked.id ], search("has:image has:link").map { |r| r["id"] }
    assert_equal [ linked.id ], search("has:link has:file in:#search-api-mine").map { |r| r["id"] }
    assert_equal [ by_third.id ], search(%(has:file from:"searcher t")).map { |r| r["id"] }
    assert_empty search(%(has:image from:"searcher t"))
    assert_equal 3, search("has:file in:#search-api-mine").size
  end

  test "has:file leaves out deleted messages, other organizations' files and other channels" do
    deleted = send_files(@channel, "gone", file_blob("gone.png", "image/png"))
    deleted.update!(deleted_at: Time.current)
    # A blob outside this organization's files (a stray embed) isn't a file here
    send_files(@channel, "stray", file_blob("x.png", "image/png", organization: create_organization("Search Api Elsewhere")))
    hidden = create_channel("search-api-hidden-files")
    ChannelMembership.create!(user: @other, channel: hidden)
    send_files(hidden, "hidden", file_blob("h.png", "image/png"))

    assert_empty search("has:file")
    assert_empty search("has:image")
  end

  test "date filters use the tz param, and fall back to UTC for an unknown zone" do
    # The 14th in Chicago, the 15th in UTC
    late = send_message(@channel, "deploy late", created_at: Time.utc(2026, 10, 15, 3))

    assert_equal [ late.id ], search_page("before:2026-10-15", tz: "America/Chicago")["messages"].map { |r| r["id"] }
    assert_empty search_page("before:2026-10-15")["messages"]
    assert_empty search_page("before:2026-10-15", tz: "Mars/Olympus")["messages"]
  end

  test "returns on:, during:, is:thread, has:pin and has:reaction filters, and applies them" do
    root = send_message(@channel, "deploy root", created_at: Time.utc(2026, 12, 1, 9))
    reply = send_message(@channel, "deploy reply", thread_root: root, created_at: Time.utc(2026, 12, 1, 10))
    Reaction.create!(message: reply, user: @user, emoji: "👍")
    Pin.create!(message: reply, channel: @channel, pinned_by: @user)
    plain = send_message(@channel, "deploy plain", created_at: Time.utc(2026, 12, 1, 11))
    Reaction.create!(message: plain, user: @user, emoji: "👍")

    body = search_page("on:2026-12-01 deploy")
    assert_equal NO_FILTERS.merge("on" => "2026-12-01"), body["filters"]
    assert_equal [ plain.id, reply.id, root.id ], body["messages"].map { |r| r["id"] }

    body = search_page("during:2026-12 is:thread")
    assert_equal NO_FILTERS.merge("during" => "2026-12", "is_thread" => true), body["filters"]
    assert_equal [ reply.id ], body["messages"].map { |r| r["id"] }

    body = search_page("during:2026 has:pin has:reaction")
    assert_equal NO_FILTERS.merge("during" => "2026", "has_pin" => true, "has_reaction" => true), body["filters"]
    assert_equal [ reply.id ], body["messages"].map { |r| r["id"] }

    assert_equal [ plain.id, reply.id ], search("has:reaction").map { |r| r["id"] }
    assert_empty search("during:2025")
  end

  test "values the new filters don't take stay text" do
    send_message(@channel, "deploy")

    body = search_page("on:soon during:2026-13 is:pinned has:pins deploy")
    assert_equal NO_FILTERS, body["filters"]
    assert_equal "on:soon during:2026-13 is:pinned has:pins deploy", body["text"]
    assert_empty body["messages"]
  end

  test "on: and during: use the tz param on DST days" do
    # In New York, 2026-03-08 (spring forward) runs 05:00 UTC to 04:00 UTC the 9th
    send_message(@channel, "deploy 7th", created_at: Time.utc(2026, 3, 8, 4, 59))
    start = send_message(@channel, "deploy 8th start", created_at: Time.utc(2026, 3, 8, 5))
    finish = send_message(@channel, "deploy 8th end", created_at: Time.utc(2026, 3, 9, 3, 59))
    send_message(@channel, "deploy 9th", created_at: Time.utc(2026, 3, 9, 4))
    # And 2026-11-01 (fall back) runs 04:00 UTC to 05:00 UTC the 2nd
    late = send_message(@channel, "deploy nov 1st late", created_at: Time.utc(2026, 11, 2, 4, 59))

    ids = ->(query, tz) { search_page(query, tz: tz)["messages"].map { |r| r["id"] } }
    assert_equal [ finish.id, start.id ], ids.call("on:2026-03-08 deploy", "America/New_York")
    assert_equal [ late.id ], ids.call("on:2026-11-01 deploy", "America/New_York")
    assert_empty ids.call("on:2026-11-01 deploy", nil)
    assert_equal [ late.id ], ids.call("during:2026-11 deploy", "America/New_York")
    assert_equal 5, ids.call("during:2026 deploy", "America/New_York").size
  end

  test "the query count of has:pin, has:reaction and is:thread doesn't grow with their matches" do
    seed = lambda do |count|
      count.times do |i|
        root = send_message(@channel, "deploy root #{i}")
        reply = send_message(@channel, "deploy #{i}", thread_root: root)
        Pin.create!(message: reply, channel: @channel, pinned_by: @user)
        Reaction.create!(message: reply, user: @user, emoji: "👍")
        Reaction.create!(message: reply, user: @other, emoji: "🎉")
      end
    end
    query = "is:thread has:pin has:reaction during:#{Date.current.year} deploy"

    seed.call(1)
    few_count = count_queries { search_page(query) }
    assert_equal 1, response.parsed_body["messages"].size
    seed.call(8)
    many_count = count_queries { search_page(query) }
    assert_equal 9, response.parsed_body["messages"].size

    assert_equal few_count, many_count
  end

  test "leaves files out of the excerpt and lists them apart, with the matched text" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("q3"), filename: "report.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    mention = %(<action-text-attachment content-type="text/x-mention" content="@Searcher Me"></action-text-attachment>)
    Message.create!(user: @other, channel: @channel,
      content: %(<div>#{mention} here is the quarterly report</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))

    get api_v1_message_search_path(q: "in:#search-api-mine Quarterly"), as: :json
    body = response.parsed_body

    assert_equal "Quarterly", body["text"]
    result = body["messages"].sole
    assert_equal "@Searcher Me here is the quarterly report", result["excerpt"]
    assert_equal [ { "id" => blob.id, "filename" => "report.pdf", "content_type" => "application/pdf" } ], result["files"]
    # A match in the filename alone still finds it
    assert_equal [ result["id"] ], search("report.pdf").map { |r| r["id"] }
  end

  test "gives the author's photo url" do
    @other.photo.attach(io: StringIO.new("png"), filename: "me.png", content_type: "image/png",
      key: "users/#{@other.id}/photos/#{SecureRandom.alphanumeric(12)}.png")
    send_message(@channel, "photo check")

    assert search("photo check").sole.dig("user", "photo_url").present?
  end
end
