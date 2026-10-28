require "test_helper"

# PCORE-124: message search is a privacy boundary. It only reaches messages in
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

  # PCORE-132
  test "continues after a (created_at, id) cursor, using the id for a shared timestamp" do
    at = 1.hour.ago.change(usec: 0)
    oldest = send_message(@channel, "report a", created_at: 2.hours.ago)
    tied = 3.times.map { |i| send_message(@channel, "report tie #{i}", created_at: at) }
    send_message(@channel, "report newest", created_at: 1.minute.ago)

    cursor = { created_at: at, id: tied[1].id }
    assert_equal [ tied[0], oldest ], Message.search("report", user: @user, organization: @organization, before: cursor).to_a
  end

  # PCORE-200
  def filtered(raw, user: @user)
    query = Message::SearchQuery.new(raw)
    Message.search(query.text, user: user, organization: @organization,
                   channel_name: query.channel_name, author_prefix: query.author_prefix).to_a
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
end
