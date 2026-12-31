require "test_helper"

# Message search is a privacy boundary. It only reaches messages in
# channels and DMs the user is a member of, in the given organization.
class MessageSearchTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("search-model-me@example.com", "Search Me")
    @other = create_user("search-model-other@example.com", "Search Other")
    @third = create_user("search-model-third@example.com", "Search Third")
    @organization = create_organization("Search Model Org")
    [ @other, @third ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
    @channel = create_channel("search-mine")
    ChannelMembership.create!(user: @user, channel: @channel)
  end

  def send_message(channel, text, user: @other, **attrs)
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>", **attrs)
  end

  def search(query, user: @user, organization: @organization)
    Message.search(query, user: user, organization: organization)
  end

  test "finds messages in the user's channels, case-insensitively" do
    hit = send_message(@channel, "The Quarterly REPORT is ready")
    send_message(@channel, "Something else")

    assert_equal [ hit ], search("report").to_a
  end

  test "skips a private channel the user is not in" do
    secret = Channel.create!(name: "search-secret", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    send_message(secret, "report from the secret channel")

    assert_empty search("report")
  end

  test "skips a public channel the user has not joined" do
    open_channel = Channel.create!(name: "search-open", organization: @organization, created_by: @other)
    send_message(open_channel, "report in a channel I never joined")

    assert_empty search("report")
  end

  test "skips a DM between other people" do
    dm = Channel.find_or_create_dm([ @other.id, @third.id ], @organization)
    send_message(dm, "report between the two of them")

    assert_empty search("report")
  end

  test "finds a DM the user is in" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    hit = send_message(dm, "report just for you")

    assert_equal [ hit ], search("report").to_a
  end

  test "skips another organization's channels, even ones the user belongs to" do
    elsewhere_org = Organization.create!(name: "Search Elsewhere Org")
    @created_objects << elsewhere_org
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "search-elsewhere", organization: elsewhere_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: elsewhere)
    send_message(elsewhere, "report in the other org", user: @user)

    assert_empty search("report")
    assert_equal 1, search("report", organization: elsewhere_org).size
  end

  test "skips deleted messages and deleted channels" do
    send_message(@channel, "deleted report").update_columns(deleted_at: Time.current)
    gone = create_channel("search-gone")
    ChannelMembership.create!(user: @user, channel: gone)
    send_message(gone, "report in a deleted channel")
    gone.update_columns(deleted_at: Time.current)

    assert_empty search("report")
  end

  test "keeps archived channels the user is in" do
    hit = send_message(@channel, "archived report")
    @channel.update_columns(archived_at: Time.current)

    assert_equal [ hit ], search("report").to_a
  end

  test "matches % and _ literally" do
    percent = send_message(@channel, "100% done")
    underscore = send_message(@channel, "see file_name")
    send_message(@channel, "100 done, filexname")

    assert_equal [ percent ], search("0%").to_a
    assert_equal [ underscore ], search("e_n").to_a
    assert_empty search("\\")
  end

  test "returns newest first" do
    old = send_message(@channel, "report one", created_at: 2.hours.ago)
    new = send_message(@channel, "report two", created_at: 1.minute.ago)

    assert_equal [ new, old ], search("report").to_a
    assert_equal Message::SEARCH_LIMIT, 50
  end

  test "continues after a (created_at, id) cursor, using the id for a shared timestamp" do
    at = 1.hour.ago.change(usec: 0)
    oldest = send_message(@channel, "report a", created_at: 2.hours.ago)
    tied = 3.times.map { |i| send_message(@channel, "report tie #{i}", created_at: at) }
    send_message(@channel, "report newest", created_at: 1.minute.ago)

    cursor = { created_at: at, id: tied[1].id }
    assert_equal [ tied[0], oldest ], Message.search("report", user: @user, organization: @organization, before: cursor).to_a
  end

  def filtered(raw, user: @user, time_zone: nil, before: nil)
    query = Message::SearchQuery.new(raw)
    Message.search(query.text, user: user, organization: @organization,
                   channel_name: query.channel_name, dm_member_prefix: query.dm_member_prefix,
                   author_prefix: query.author_prefix, sent_before: query.before, sent_after: query.after,
                   sent_on: query.on, sent_during: query.during_dates, is_thread: query.is_thread,
                   has_link: query.has_link, has_file: query.has_file, has_image: query.has_image,
                   has_pin: query.has_pin, has_reaction: query.has_reaction,
                   time_zone: time_zone, before: before).to_a
  end

  def filter_fixture
    @ana = create_user("search-model-ana@example.com", "Ana Lopez")
    @anabel = create_user("search-model-anabel@example.com", "anabel Ruiz")
    @general = create_channel("Search General")
    @random = create_channel("search-random")
    [ @general, @random ].each { |c| ChannelMembership.create!(user: @user, channel: c) }
  end

  test "in: limits to that channel, ignoring case and a leading #" do
    filter_fixture
    hit = send_message(@general, "deploy today")
    send_message(@random, "deploy tomorrow")

    assert_equal [ hit ], filtered(%(in:"search general" deploy))
    assert_equal [ hit ], filtered(%(in:"#SEARCH GENERAL" deploy))
    assert_equal [ hit ], filtered(%(deploy in:"Search General"))
  end

  test "a filter without text lists that channel's newest messages" do
    filter_fixture
    old = send_message(@random, "first", created_at: 2.hours.ago)
    new = send_message(@random, "second", created_at: 1.minute.ago)
    send_message(@general, "elsewhere")

    assert_equal [ new, old ], filtered("in:search-random")
  end

  test "from: matches the start of the author's name, every such author" do
    filter_fixture
    by_ana = send_message(@general, "deploy one", user: @ana, created_at: 2.minutes.ago)
    by_anabel = send_message(@random, "deploy two", user: @anabel, created_at: 1.minute.ago)
    send_message(@general, "deploy three", user: @other)
    send_message(@general, "deploy by a Diana", user: create_user("search-model-diana@example.com", "Diana"))

    assert_equal [ by_anabel, by_ana ], filtered("from:ANA deploy")
    assert_equal [ by_ana ], filtered(%(from:"ana l"))
    assert_equal [ by_ana ], filtered("from:@Ana deploy one")
  end

  test "from: and in:@ match the display name as well as the full name" do
    filter_fixture
    @ana.update!(display_name: "Nina")
    by_ana = send_message(@general, "deploy one", user: @ana)
    send_message(@general, "deploy two", user: @other)
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    @created_objects << dm
    in_dm = send_message(dm, "deploy three", user: @ana)

    assert_equal [ in_dm, by_ana ], filtered("from:nina deploy")
    assert_equal [ in_dm, by_ana ], filtered("from:ana deploy")
    assert_equal [ in_dm ], filtered("in:@Nina deploy")
    assert_equal [ in_dm ], filtered("in:@ana deploy")
  end

  test "in: and from: combine" do
    filter_fixture
    hit = send_message(@general, "deploy", user: @ana)
    send_message(@random, "deploy", user: @ana)
    send_message(@general, "deploy", user: @other)

    assert_equal [ hit ], filtered(%(in:"search general" from:ana deploy))
  end

  test "an unknown channel or author finds nothing" do
    filter_fixture
    send_message(@general, "deploy")

    assert_empty filtered("in:nowhere deploy")
    assert_empty filtered("from:zed deploy")
    assert_empty filtered("from:% deploy")
  end

  test "in: never reaches a channel the user is not a member of, or a DM by name" do
    secret = Channel.create!(name: "search-secret", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    send_message(secret, "deploy secret")
    open_channel = Channel.create!(name: "search-open", organization: @organization, created_by: @other)
    send_message(open_channel, "deploy open")
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    send_message(dm, "deploy dm")

    assert_empty filtered("in:search-secret")
    assert_empty filtered("in:search-open deploy")
    assert_empty filtered(%(in:"#{dm.name}" deploy)) if dm.name.present?
    assert_nil Message.search_channel("search-secret", user: @user, organization: @organization)
  end

  test "from: keeps cursor paging" do
    filter_fixture
    at = 1.hour.ago.change(usec: 0)
    tied = 3.times.map { |i| send_message(@general, "tie #{i}", user: @ana, created_at: at) }
    send_message(@general, "tie other", user: @other, created_at: at)

    cursor = { created_at: at, id: tied[2].id }
    assert_equal [ tied[1], tied[0] ],
                 Message.search("", user: @user, organization: @organization, author_prefix: "ana", before: cursor).to_a
  end

  test "stores plain text on create and refreshes it on update" do
    message = send_message(@channel, "first <b>draft</b>")
    assert_equal "first draft", message.reload.plain_text.squish

    message.update!(content: "<div>second version</div>")
    assert_equal "second version", message.reload.plain_text.squish
    assert_equal [ message ], search("second").to_a
    assert_empty search("draft")
  end

  def sqlite?
    Message.connection.adapter_name == "SQLite"
  end

  # Ids the messages_fts trigram index matches for +term+ (SQLite only)
  def fts_ids(term)
    Message.connection.select_values(
      Message.sanitize_sql([ "SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?", %("#{term}") ])
    )
  end

  def assert_fts_intact
    Message.connection.execute("INSERT INTO messages_fts(messages_fts, rank) VALUES ('integrity-check', 1)")
  end

  test "edits move the message in the search index" do
    message = send_message(@channel, "first draft of the plan")
    message.update!(content: "<div>final version</div>")

    assert_empty search("draft")
    assert_equal [ message ], search("FINAL").to_a
    next unless sqlite?

    assert_empty fts_ids("draft")
    assert_equal [ message.id ], fts_ids("final")
    assert_fts_intact
  end

  test "a hard delete leaves the search index" do
    message = send_message(@channel, "short lived announcement")
    message.destroy!

    assert_empty search("announcement")
    next unless sqlite?

    assert_empty fts_ids("announcement")
    assert_fts_intact
  end

  test "terms of 3 or more characters use the trigram index, shorter ones a plain scan" do
    ok = send_message(@channel, "OK, shipping")
    send_message(@channel, "nothing here")

    assert_equal [ ok ], search("ok").to_a
    assert_equal [ ok ], search("k,").to_a
    assert_equal [ ok ], search("ok,").to_a
    next unless sqlite?

    assert_no_match(/messages_fts/, search("ok").to_sql)
    assert_match(/messages_fts/, search("ok,").to_sql)
  end

  test "channel_id narrows to that channel, among the user's own" do
    other_channel = create_channel("search-also-mine")
    ChannelMembership.create!(user: @user, channel: other_channel)
    hit = send_message(@channel, "deploy here")
    send_message(other_channel, "deploy there")
    secret = Channel.create!(name: "search-secret-id", organization: @organization, kind: :private_channel, created_by: @other)
    send_message(secret, "deploy secret")

    assert_equal [ hit ], Message.search("deploy", user: @user, organization: @organization, channel_id: @channel.id).to_a
    assert_empty Message.search("deploy", user: @user, organization: @organization, channel_id: secret.id)
  end

  test "a narrowed search skips the index for a term with many matches" do
    hit = send_message(@channel, "deploy here")
    narrowed = -> { Message.search("deploy", user: @user, organization: @organization, channel_id: @channel.id) }
    by_name = -> { Message.search("deploy", user: @user, organization: @organization, channel_name: "search-mine") }

    # SQLite filters by messages_fts; PostgreSQL's index needs lower(plain_text) as is
    uses_index = ->(relation) { relation.to_sql.match?(sqlite? ? /messages_fts/ : /LOWER\(messages\.plain_text\) LIKE/) }

    assert_equal 1, Message.text_index_matches("DEPLOY", limit: 5)
    assert uses_index.(narrowed.call)
    Message.stub(:text_index_matches, Message::COMMON_TERM_MATCHES) do
      assert_not uses_index.(narrowed.call)
      assert_not uses_index.(by_name.call)
      assert uses_index.(search("deploy"))
      assert_equal [ hit ], narrowed.call.to_a
    end
  end

  # A page of an org-wide search, as the search endpoint asks for one
  def paged(query, limit:, **options)
    Message.search(query, user: @user, organization: @organization, limit: limit, **options)
  end

  def merged?(relation)
    relation.to_sql.include?("UNION ALL")
  end

  def common_terms(&block)
    Message.stub(:text_index_matches, Message::COMMON_TERM_MATCHES, &block)
  end

  # Four channels of the user's, the newest six matches all in the first, the
  # rest spread over the others with a timestamp shared across channels, plus
  # matches the search must never return
  def merge_fixture
    channels = [ @channel ] + 3.times.map do |i|
      create_channel("search-merge-#{i}").tap { |c| ChannelMembership.create!(user: @user, channel: c) }
    end
    tie = 3.hours.ago.change(usec: 0)
    6.times { |i| send_message(channels[0], "deploy newest #{i}", created_at: (10 + i).minutes.ago) }
    9.times { |i| send_message(channels[1 + i % 3], "deploy older #{i}", created_at: (i < 3 ? tie : (4 + i).hours.ago)) }
    send_message(channels[2], "unrelated", created_at: 1.minute.ago)
    send_message(channels[3], "deploy deleted", created_at: 1.minute.ago).update_columns(deleted_at: Time.current)
    secret = Channel.create!(name: "search-merge-secret", organization: @organization, kind: :private_channel, created_by: @other)
    send_message(secret, "deploy secret", created_at: 1.minute.ago)
    channels
  end

  test "an org-wide page of a common term merges each channel's newest messages, in the index's order" do
    merge_fixture
    everything = search("deploy").to_a
    assert_equal 15, everything.size

    common_terms do
      first = paged("deploy", limit: 5)
      assert merged?(first)
      assert_no_match(/messages_fts/, first.to_sql)
      assert_equal everything.first(5), first.to_a

      # Pages on through the shared timestamp, by the cursor the endpoint sends
      pages = []
      cursor = nil
      loop do
        page = paged("deploy", limit: 4, before: cursor).to_a
        pages.concat(page)
        break if page.size < 4

        cursor = { created_at: page.last.created_at, id: page.last.id }
      end
      assert_equal everything, pages
    end
  end

  test "a merged search keeps the date filters" do
    merge_fixture

    common_terms do
      relation = paged("deploy", limit: 50, sent_before: Date.current)
      assert merged?(relation)
      assert_equal filtered("deploy before:#{Date.current.iso8601}"), relation.to_a
    end
  end

  test "an org-wide common term keeps the index with from: or has:, and without a page size" do
    merge_fixture

    common_terms do
      assert_not merged?(paged("deploy", limit: 5, author_prefix: "search"))
      assert_not merged?(paged("deploy", limit: 5, has_link: true))
      %i[is_thread has_pin has_reaction].each { |filter| assert_not merged?(paged("deploy", limit: 5, filter => true)) }
      assert merged?(paged("deploy", limit: 5, sent_on: Date.current))
      assert_not merged?(search("deploy"))
      assert_match(/messages_fts/, paged("deploy", limit: 5, author_prefix: "search").to_sql) if sqlite?
    end
  end

  test "a rare term keeps the index, and one channel needs no merge" do
    merge_fixture

    assert_not merged?(paged("deploy", limit: 5))
    common_terms { assert_not merged?(paged("deploy", limit: 5, channel_id: @channel.id)) }
  end

  test "a term under 3 characters merges without counting its matches" do
    channels = merge_fixture
    hit = send_message(channels[3], "ok then", created_at: 2.minutes.ago)

    Message.stub(:text_index_matches, ->(*) { flunk "counted matches" }) do
      relation = paged("ok", limit: 5)
      assert merged?(relation)
      assert_equal [ hit ], relation.to_a
    end
  end

  test "newest_per_channel splits many channels over several unions" do
    channels = merge_fixture
    relation = Message.not_deleted.matching_text("deploy", indexed: false).order(created_at: :desc, id: :desc)
    everything = search("deploy").to_a

    merged = Message.newest_per_channel(relation, channels.map(&:id), 5, union_size: 3)
    assert_equal 2, merged.to_sql.scan(/\bpart_\d+\b/).uniq.size
    assert_equal everything.first(5), merged.limit(5).to_a
  end

  test "the search index builds from existing messages, and building it again changes nothing" do
    message = send_message(@channel, "written before the index")
    connection = Message.connection
    Message::TextSearchIndex.drop(connection)
    Message::TextSearchIndex.create(connection)
    Message::TextSearchIndex.create(connection)

    assert_equal [ message ], search("before the").to_a
    if sqlite?
      assert_equal [ message.id ], fts_ids("before the")
      assert_fts_intact
    end
  end

  # to_sql inlines binds, so this asks PostgreSQL what it was sent: a
  # prepared statement goes generic from its sixth run and skips the trigram
  # index (PCORE-438, PCORE-521)
  test "the search query runs unprepared, so PostgreSQL never plans it generically" do
    connection = Message.connection
    skip "prepared statements and generic plans are PostgreSQL's: run bin/ci-pg" unless connection.adapter_name == "PostgreSQL"
    hit = send_message(@channel, "deploy at noon")
    prepared = -> {
      connection.select_rows("SELECT statement, generic_plans FROM pg_prepared_statements WHERE statement LIKE '%plain_text%'")
    }

    connection.uncached do
      # The probe sees prepared statements: a hash condition is one
      6.times { Message.where(id: hit.id, plain_text: "deploy at noon").to_a }
      assert_not_empty prepared.call

      connection.clear_cache!
      # Over several channels a hash condition would render an IN list, which
      # Rails never prepares; on one it renders "= $n" and would be prepared
      7.times do
        assert_equal [ hit ], search("deploy").to_a
        assert_equal [ hit ], Message.search("deploy", user: @user, organization: @organization, channel_id: @channel.id).to_a
      end
    end

    assert_empty prepared.call
  end

  test "quotes and FTS syntax in a term match literally" do
    quoted = send_message(@channel, %(she said "ship it" and it's done))
    send_message(@channel, "ship it now OR NEVER")

    assert_equal [ quoted ], search(%("ship it")).to_a
    assert_equal [ quoted ], search("it's").to_a
    assert_empty search("ship OR now")
    assert_empty search("ship*")
    assert_empty search("%_%")
  end

  test "case folding stays the database's LOWER, not the index's" do
    send_message(@channel, "Éclair for everyone")

    assert_equal 1, search("éclair").count unless sqlite?
    # SQLite's LOWER folds ASCII only, as before the index; the trigram index
    # folds É too, so it narrows to this message and the LIKE leaves it out
    assert_empty search("éclair") if sqlite?
    assert_equal 1, search("Éclair").count
  end

  test "the migration backfills plain text from the rich text body" do
    require Rails.root.join("db/migrate/20261023170000_add_plain_text_to_messages")
    message = send_message(@channel, "backfill <i>me</i>")
    message.update_columns(plain_text: "")

    migration = AddPlainTextToMessages.new
    migration.verbose = false
    migration.backfill

    assert_equal "backfill me", message.reload.plain_text.squish
  end

  test "the migration logs how many messages it backfilled, in the singular for one" do
    require Rails.root.join("db/migrate/20261023170000_add_plain_text_to_messages")
    migration = AddPlainTextToMessages.new
    migration.verbose = true
    # The column already exists in the test schema
    migration.define_singleton_method(:add_column) { |*| }
    migration.define_singleton_method(:backfill) { 1 }
    out, = capture_io { migration.up }

    assert_match(/Backfilled plain text for 1 message$/, out)
  end

  test "before: and after: leave out the named day, in UTC by default" do
    on_14th = send_message(@channel, "deploy a", created_at: Time.utc(2026, 10, 14, 23, 59))
    on_15th_start = send_message(@channel, "deploy b", created_at: Time.utc(2026, 10, 15, 0, 0))
    on_15th_end = send_message(@channel, "deploy c", created_at: Time.utc(2026, 10, 15, 23, 59))
    on_16th = send_message(@channel, "deploy d", created_at: Time.utc(2026, 10, 16, 0, 0))

    assert_equal [ on_14th ], filtered("before:2026-10-15 deploy")
    assert_equal [ on_16th ], filtered("after:2026-10-15 deploy")
    assert_equal [ on_15th_end, on_15th_start ], filtered("after:2026-10-14 before:2026-10-16")
    assert_empty filtered("after:2026-10-16 before:2026-10-14")
  end

  test "before: and after: days start at midnight in the given time zone" do
    chicago = ActiveSupport::TimeZone["America/Chicago"]
    # 2026-10-15 03:00 UTC is still the 14th in Chicago (UTC-5)
    late_on_14th = send_message(@channel, "deploy late", created_at: Time.utc(2026, 10, 15, 3, 0))
    on_15th = send_message(@channel, "deploy next", created_at: Time.utc(2026, 10, 15, 6, 0))

    assert_equal [ late_on_14th ], filtered("before:2026-10-15", time_zone: chicago)
    assert_empty filtered("before:2026-10-15")
    assert_equal [ on_15th ], filtered("after:2026-10-14", time_zone: chicago)
    assert_equal [ on_15th, late_on_14th ], filtered("after:2026-10-14")
  end

  test "dates keep cursor paging" do
    at = Time.utc(2026, 10, 10, 12)
    tied = 3.times.map { |i| send_message(@channel, "tie #{i}", created_at: at) }
    send_message(@channel, "too new", created_at: Time.utc(2026, 10, 20))

    assert_equal [ tied[1], tied[0] ], filtered("before:2026-10-15", before: { created_at: at, id: tied[2].id })
  end

  test "has:link keeps messages with a link, typed or behind a label" do
    typed = send_message(@channel, "deploy docs at https://example.com/docs", created_at: 3.minutes.ago)
    labelled = send_message(@channel, %(deploy <a href="http://example.com/x">notes</a>), created_at: 2.minutes.ago)
    send_message(@channel, "deploy notes, no link", created_at: 1.minute.ago)
    send_message(@channel, "deploy notes at ftp://example.com")

    assert_equal [ labelled, typed ], filtered("has:link deploy")
    assert_equal [ labelled ], filtered("has:link notes")
  end

  test "has_link follows edits" do
    message = send_message(@channel, "no link yet")
    assert_not message.reload.has_link

    message.update!(content: "<div>now https://example.com</div>")
    assert message.reload.has_link

    message.update!(content: "<div>gone again</div>")
    assert_not message.reload.has_link
  end

  test "the has_link migration flags messages with a link" do
    require Rails.root.join("db/migrate/20261028223000_add_has_link_to_messages")
    linked = send_message(@channel, %(see <a href="https://example.com">this</a>))
    plain = send_message(@channel, "mentions http but has no url")
    Message.where(id: [ linked.id, plain.id ]).update_all(has_link: false)

    migration = AddHasLinkToMessages.new
    migration.verbose = false

    assert_equal 1, migration.backfill
    assert linked.reload.has_link
    assert_not plain.reload.has_link
  end

  test "in:@ finds DMs with someone whose name starts with it" do
    filter_fixture
    with_ana = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    with_anabel = Channel.find_or_create_dm([ @user.id, @anabel.id ], @organization)
    group = Channel.find_or_create_dm([ @user.id, @ana.id, @other.id ], @organization)
    with_other = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    in_ana_dm = send_message(with_ana, "deploy", user: @user, created_at: 4.minutes.ago)
    in_anabel_dm = send_message(with_anabel, "deploy", user: @anabel, created_at: 3.minutes.ago)
    in_group = send_message(group, "deploy", user: @other, created_at: 2.minutes.ago)
    send_message(with_other, "deploy", user: @other, created_at: 1.minute.ago)
    send_message(@general, "deploy", user: @ana)

    assert_equal [ in_group, in_anabel_dm, in_ana_dm ], filtered("in:@ana deploy")
    assert_equal [ in_group, in_ana_dm ], filtered(%(in:@"ana lopez"))
    assert_empty filtered("in:@zed")
  end

  test "in:@ never reaches other people's DMs, and only matches you in a DM with yourself" do
    filter_fixture
    theirs = Channel.find_or_create_dm([ @other.id, @ana.id ], @organization)
    send_message(theirs, "deploy secret", user: @ana)
    with_ana = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    send_message(with_ana, "deploy shared", user: @ana)
    solo = Channel.find_or_create_dm([ @user.id ], @organization)
    note = send_message(solo, "deploy note to self", user: @user)

    assert_equal [ note ], filtered(%(in:@"search me"))
    assert_empty filtered(%(in:@"search other"))
  end

  test "on: keeps the named day only, in UTC by default" do
    send_message(@channel, "deploy a", created_at: Time.utc(2026, 11, 30, 23, 59))
    first = send_message(@channel, "deploy b", created_at: Time.utc(2026, 12, 1, 0, 0))
    last = send_message(@channel, "deploy c", created_at: Time.utc(2026, 12, 1, 23, 59, 59))
    send_message(@channel, "deploy d", created_at: Time.utc(2026, 12, 2, 0, 0))

    assert_equal [ last, first ], filtered("on:2026-12-01 deploy")
    assert_empty filtered("on:2026-12-01 after:2026-12-01")
  end

  # Each day runs from one local midnight to the next, so a DST day is 23 or 25 hours long
  test "on: covers a whole DST day in the given time zone" do
    new_york = ActiveSupport::TimeZone["America/New_York"]
    # Spring forward: 2026-03-08 runs 05:00 UTC (EST) to 04:00 UTC the 9th (EDT)
    send_message(@channel, "spring before", created_at: Time.utc(2026, 3, 8, 4, 59))
    spring_start = send_message(@channel, "spring start", created_at: Time.utc(2026, 3, 8, 5, 0))
    spring_end = send_message(@channel, "spring end", created_at: Time.utc(2026, 3, 9, 3, 59))
    send_message(@channel, "spring after", created_at: Time.utc(2026, 3, 9, 4, 0))
    # Fall back: 2026-11-01 runs 04:00 UTC (EDT) to 05:00 UTC the 2nd (EST)
    send_message(@channel, "fall before", created_at: Time.utc(2026, 11, 1, 3, 59))
    fall_start = send_message(@channel, "fall start", created_at: Time.utc(2026, 11, 1, 4, 0))
    fall_end = send_message(@channel, "fall end", created_at: Time.utc(2026, 11, 2, 4, 59))
    send_message(@channel, "fall after", created_at: Time.utc(2026, 11, 2, 5, 0))

    assert_equal [ spring_end, spring_start ], filtered("on:2026-03-08 spring", time_zone: new_york)
    assert_equal [ fall_end, fall_start ], filtered("on:2026-11-01 fall", time_zone: new_york)
  end

  test "on: a day whose midnight doesn't exist starts when the clocks do" do
    santiago = ActiveSupport::TimeZone["America/Santiago"]
    # Chile springs forward at midnight: 2026-09-06 starts at 01:00 -03 (04:00 UTC)
    # and ends at midnight -03 (03:00 UTC on the 7th)
    on_5th = send_message(@channel, "deploy late on the 5th", created_at: Time.utc(2026, 9, 6, 3, 59))
    first = send_message(@channel, "deploy first", created_at: Time.utc(2026, 9, 6, 4, 0))
    last = send_message(@channel, "deploy last", created_at: Time.utc(2026, 9, 7, 2, 59))
    send_message(@channel, "deploy on the 7th", created_at: Time.utc(2026, 9, 7, 3, 0))

    assert_equal [ last, first ], filtered("on:2026-09-06", time_zone: santiago)
    assert_equal [ on_5th ], filtered("on:2026-09-05", time_zone: santiago)
  end

  test "during: keeps a month or a year, across DST changes in the given time zone" do
    new_york = ActiveSupport::TimeZone["America/New_York"]
    # March 2026 runs 05:00 UTC Mar 1 (EST) to 04:00 UTC Apr 1 (EDT)
    feb = send_message(@channel, "deploy feb", created_at: Time.utc(2026, 3, 1, 4, 59))
    march_start = send_message(@channel, "deploy march start", created_at: Time.utc(2026, 3, 1, 5, 0))
    march_end = send_message(@channel, "deploy march end", created_at: Time.utc(2026, 4, 1, 3, 59))
    april = send_message(@channel, "deploy april", created_at: Time.utc(2026, 4, 1, 4, 0))
    # 2026 runs 05:00 UTC Jan 1 to 05:00 UTC Jan 1 2027 (EST both ends)
    send_message(@channel, "deploy 2025", created_at: Time.utc(2026, 1, 1, 4, 59))
    year_start = send_message(@channel, "deploy 2026 start", created_at: Time.utc(2026, 1, 1, 5, 0))
    year_end = send_message(@channel, "deploy 2026 end", created_at: Time.utc(2027, 1, 1, 4, 59))
    send_message(@channel, "deploy 2027", created_at: Time.utc(2027, 1, 1, 5, 0))

    assert_equal [ march_end, march_start ], filtered("during:2026-03 deploy", time_zone: new_york)
    assert_equal [ year_end, april, march_end, march_start, feb, year_start ], filtered("during:2026 deploy", time_zone: new_york)
    assert_equal [ march_start ], filtered("during:2026-03 on:2026-03-01", time_zone: new_york)
    assert_empty filtered("during:2026-03 on:2026-04-01", time_zone: new_york)
  end

  test "during: keeps cursor paging" do
    at = Time.utc(2026, 10, 10, 12)
    tied = 3.times.map { |i| send_message(@channel, "tie #{i}", created_at: at) }
    send_message(@channel, "too new", created_at: Time.utc(2026, 11, 1))

    assert_equal [ tied[1], tied[0] ], filtered("during:2026-10", before: { created_at: at, id: tied[2].id })
  end

  test "is:thread keeps thread replies only" do
    root = send_message(@channel, "deploy root", created_at: 3.minutes.ago)
    reply = send_message(@channel, "deploy reply", thread_root: root, created_at: 2.minutes.ago)
    send_message(@channel, "deploy plain", created_at: 1.minute.ago)

    assert_equal [ reply ], filtered("is:thread deploy")
    assert_equal [ reply ], filtered("is:thread")
  end

  test "has:pin keeps pinned messages, has:reaction those with any reaction" do
    pinned = send_message(@channel, "deploy pinned", created_at: 3.minutes.ago)
    Pin.create!(message: pinned, channel: @channel, pinned_by: @other)
    reacted = send_message(@channel, "deploy reacted", created_at: 2.minutes.ago)
    Reaction.create!(message: reacted, user: @user, emoji: "👍")
    Reaction.create!(message: reacted, user: @other, emoji: "🎉")
    send_message(@channel, "deploy plain", created_at: 1.minute.ago)

    assert_equal [ pinned ], filtered("has:pin deploy")
    assert_equal [ reacted ], filtered("has:reaction deploy")
    assert_empty filtered("has:pin has:reaction")

    Pin.create!(message: reacted, channel: @channel, pinned_by: @other)
    assert_equal [ reacted ], filtered("has:pin has:reaction")
  end

  test "is:thread, has:pin and has:reaction combine with from: and in:" do
    filter_fixture
    root = send_message(@general, "deploy root", user: @ana)
    mine = send_message(@general, "deploy reply", user: @ana, thread_root: root)
    Reaction.create!(message: mine, user: @user, emoji: "👍")
    other = send_message(@random, "deploy reply", user: @ana, thread_root: send_message(@random, "deploy root"))
    Reaction.create!(message: other, user: @user, emoji: "👍")
    Pin.create!(message: other, channel: @random, pinned_by: @user)

    assert_equal [ other, mine ], filtered("is:thread has:reaction from:ana")
    assert_equal [ mine ], filtered(%(is:thread has:reaction in:"search general"))
    assert_equal [ other ], filtered("has:pin from:ana deploy")
  end

  test "has:pin and has:reaction never reach other channels or deleted messages" do
    hidden = create_channel("search-hidden-pins")
    ChannelMembership.create!(user: @other, channel: hidden)
    hidden_msg = send_message(hidden, "deploy hidden")
    Pin.create!(message: hidden_msg, channel: hidden, pinned_by: @other)
    Reaction.create!(message: hidden_msg, user: @other, emoji: "👍")
    gone = send_message(@channel, "deploy gone")
    Reaction.create!(message: gone, user: @user, emoji: "👍")
    gone.update_columns(deleted_at: Time.current)

    assert_empty filtered("has:pin")
    assert_empty filtered("has:reaction")
  end
end
