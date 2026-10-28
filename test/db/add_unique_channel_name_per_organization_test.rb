require "test_helper"
require Rails.root.join("db/migrate/20261023150000_add_unique_channel_name_per_organization")

# PCORE-121: the migration renames duplicate channel names with a numbered
# suffix (oldest keeps its name), deletes nothing, then adds the unique index.
# SQLite runs DDL inside the test transaction, so the index comes back on rollback.
class AddUniqueChannelNamePerOrganizationTest < ActiveSupport::TestCase
  INDEX = AddUniqueChannelNamePerOrganization::INDEX_NAME

  def setup
    @created_objects = []
    @user = create_user("name-migration-owner@example.com", "Org Owner")
    @organization = create_organization("Name Migration Org")
    @other_org = create_organization("Name Migration Other Org")

    connection.remove_index :channels, name: INDEX
  end

  def connection
    ActiveRecord::Base.connection
  end

  def insert_channel(name, organization: @organization, **attrs)
    Channel.new(name: name, organization: organization, **attrs).tap { |c| c.save!(validate: false) }
  end

  def migrate
    migration = AddUniqueChannelNamePerOrganization.new
    migration.verbose = false
    migration.up
  end

  test "renames later duplicates with a suffix, keeps the oldest, and deletes nothing" do
    first = insert_channel("Design")
    second = insert_channel("design")
    third = insert_channel("DESIGN")
    taken_suffix = insert_channel("Design (2)")
    elsewhere = insert_channel("Design", organization: @other_org)

    assert_no_difference -> { Channel.count } do
      migrate
    end

    assert_equal "Design", first.reload.name
    assert_equal "Design (2)", taken_suffix.reload.name
    assert_equal "design (3)", second.reload.name
    assert_equal "DESIGN (4)", third.reload.name
    assert_equal "Design", elsewhere.reload.name
    assert connection.index_exists?(:channels, nil, name: INDEX)
  end

  test "squishes whitespace first, so names that differ only in spacing are duplicates" do
    first = insert_channel("Release planning")
    second = insert_channel("  Release   planning ")

    migrate

    assert_equal "Release planning", first.reload.name
    assert_equal "Release planning (2)", second.reload.name
  end

  test "logs how many names it renamed, in the singular for one" do
    insert_channel("Design")
    insert_channel("Design")

    migration = AddUniqueChannelNamePerOrganization.new
    migration.verbose = true
    out, = capture_io { migration.up }

    assert_match(/Renamed 1 duplicate channel name$/, out)
  end

  test "keeps a suffixed name within 100 characters" do
    insert_channel("a" * 100)
    long = insert_channel("A" * 100)

    migrate

    assert_equal "#{"A" * 96} (2)", long.reload.name
  end

  test "leaves DMs and deleted channels alone" do
    deleted = insert_channel("General", deleted_at: Time.current)
    Channel.create!(organization: @organization, kind: :dm)
    Channel.create!(organization: @organization, kind: :dm)

    migrate

    assert_equal "General", deleted.reload.name
    assert_equal "General", @organization.channels.not_deleted.find_by!(name: "General").name
  end
end
