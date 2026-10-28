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
