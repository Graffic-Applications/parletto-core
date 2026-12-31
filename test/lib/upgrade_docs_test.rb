require "test_helper"

# UPGRADING.md and CHANGELOG.md tell an install how many migrations its
# upgrade runs. bin/upgrade-test checks the same count, but it is not part of
# bin/ci, so a PR that adds a migration could leave the numbers stale (the
# stranger test of PCORE-546 found CHANGELOG.md saying 58 when 60 ran).
class UpgradeDocsTest < ActiveSupport::TestCase
  # The newest migration in v0.1.2 (and v0.1.1, which has the same ones)
  V012_NEWEST_MIGRATION = "20261022090654"
  # The newest migration in v0.1.3
  V013_NEWEST_MIGRATION = "20261124150000"
  # The newest migration in v0.1.6
  V016_NEWEST_MIGRATION = "20261213120000"
  # The newest migration in v0.1.8
  V018_NEWEST_MIGRATION = "20261214120000"
  # The newest migration in v0.1.9 (and v0.1.10, v0.1.11)
  V019_NEWEST_MIGRATION = "20261214150000"
  # The newest migration in v0.1.12
  V0112_NEWEST_MIGRATION = "20261216180000"
  # The newest migration in v0.1.13
  V0113_NEWEST_MIGRATION = "20261217120000"
  # The newest migration in v0.1.14
  V0114_NEWEST_MIGRATION = "20261217130000"
  # The newest migration in v0.1.15
  V0115_NEWEST_MIGRATION = "20261217150000"
  # The newest migration in v0.1.18
  V0118_NEWEST_MIGRATION = "20261217160000"
  # The newest migration in v0.1.21
  V0121_NEWEST_MIGRATION = "20261225130000"
  # The newest migration in v0.1.22
  V0122_NEWEST_MIGRATION = "20261225140000"
  # The newest migration in v0.1.50 (v0.1.49 has the same)
  V0150_NEWEST_MIGRATION = "20261229181437"
  # The newest migration in v0.1.51
  V0151_NEWEST_MIGRATION = "20261231152317"

  test "the v0.1.2 -> v0.1.3 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.3" do
    count = migration_versions.count { |version| version > V012_NEWEST_MIGRATION && version <= V013_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/It has (\d+) new migrations/, 1]
    changelog = Rails.root.join("CHANGELOG.md").read[/(\d+) migrations run on the first boot/, 1]

    assert_equal count.to_s, upgrading, "UPGRADING.md's v0.1.2 → v0.1.3 note should say \"It has #{count} new migrations\""
    assert_equal count.to_s, changelog, "CHANGELOG.md's 0.1.3 section should say \"#{count} migrations run on the first boot\""
  end

  test "the v0.1.3 -> v0.1.4 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.3 → v0\.1\.4\n\n.*$/]
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.3 runs no migrations"
  end

  test "the v0.1.4 -> v0.1.5 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.4 → v0\.1\.5\n\n.*$/]
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.4 runs no migrations"
  end

  # v0.1.4 and v0.1.5 have none, so v0.1.6's are the ones after v0.1.3's
  test "the v0.1.5 -> v0.1.6 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.6" do
    count = migration_versions.count { |version| version > V013_NEWEST_MIGRATION && version <= V016_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.5 → v0\.1\.6\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.5 → v0.1.6 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.5 runs #{count} #{noun}"
  end

  test "the v0.1.6 -> v0.1.7 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.6 → v0\.1\.7\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.6 → v0.1.7 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.6 runs no migrations"
  end

  # v0.1.7 has none, so v0.1.8's are the ones after v0.1.6's
  test "the v0.1.7 -> v0.1.8 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.8" do
    count = migration_versions.count { |version| version > V016_NEWEST_MIGRATION && version <= V018_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.7 → v0\.1\.8\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.7 → v0.1.8 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.7 runs #{count} #{noun}"
  end

  test "the v0.1.8 -> v0.1.9 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.9" do
    count = migration_versions.count { |version| version > V018_NEWEST_MIGRATION && version <= V019_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.8 → v0\.1\.9\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.8 → v0.1.9 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.8 runs #{count} #{noun}"
  end

  test "the v0.1.9 -> v0.1.10 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.9 → v0\.1\.10\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.9 → v0.1.10 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.9 runs no migrations"
  end

  test "the v0.1.10 -> v0.1.11 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.10 → v0\.1\.11\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.10 → v0.1.11 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.10 runs no migrations"
  end

  test "the v0.1.11 -> v0.1.12 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.12" do
    count = migration_versions.count { |version| version > V019_NEWEST_MIGRATION && version <= V0112_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.11 → v0\.1\.12\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.11 → v0.1.12 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.11 runs #{count} #{noun}"
  end

  test "the v0.1.12 -> v0.1.13 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.13" do
    count = migration_versions.count { |version| version > V0112_NEWEST_MIGRATION && version <= V0113_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.12 → v0\.1\.13\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.12 → v0.1.13 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.12 runs #{count} #{noun}"
  end

  test "the v0.1.13 -> v0.1.14 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.14" do
    count = migration_versions.count { |version| version > V0113_NEWEST_MIGRATION && version <= V0114_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.13 → v0\.1\.14\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.13 → v0.1.14 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.13 runs #{count} #{noun}"
  end

  test "the v0.1.14 -> v0.1.15 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.15" do
    count = migration_versions.count { |version| version > V0114_NEWEST_MIGRATION && version <= V0115_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.14 → v0\.1\.15\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.14 → v0.1.15 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.14 runs #{count} #{noun}"
  end

  test "the v0.1.15 -> v0.1.16 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.15 → v0\.1\.16\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.15 → v0.1.16 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.15 runs no migrations"
  end

  test "the v0.1.16 -> v0.1.17 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.16 → v0\.1\.17\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.16 → v0.1.17 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.16 runs no migrations"
  end

  # v0.1.16 and v0.1.17 have none, so v0.1.18's are the ones after v0.1.15's
  test "the v0.1.17 -> v0.1.18 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.18" do
    count = migration_versions.count { |version| version > V0115_NEWEST_MIGRATION && version <= V0118_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.17 → v0\.1\.18\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.17 → v0.1.18 note"
    noun = count == 1 ? "migration" : "migrations"
    assert_includes upgrading, "It has #{count} new #{noun}"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.17 runs #{count} #{noun}"
  end

  test "the v0.1.18 -> v0.1.19 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.18 → v0\.1\.19\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.18 → v0.1.19 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.18 runs no migrations"
  end

  test "the v0.1.19 -> v0.1.20 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.19 → v0\.1\.20\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.19 → v0.1.20 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.19 runs no migrations"
  end

  # v0.1.19 and v0.1.20 have none, so v0.1.21's are the ones after v0.1.18's
  test "the v0.1.20 -> v0.1.21 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.21" do
    count = migration_versions.count { |version| version > V0118_NEWEST_MIGRATION && version <= V0121_NEWEST_MIGRATION }
    assert_equal 2, count

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.20 → v0\.1\.21\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.20 → v0.1.21 note"
    assert_includes upgrading, "It has #{count} new migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.20 runs two migrations"
  end

  test "the v0.1.21 -> v0.1.22 migration count in UPGRADING.md and CHANGELOG.md matches v0.1.22" do
    count = migration_versions.count { |version| version > V0121_NEWEST_MIGRATION && version <= V0122_NEWEST_MIGRATION }
    assert_equal 1, count

    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.21 → v0\.1\.22\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.21 → v0.1.22 note"
    assert_includes upgrading, "It has #{count} new migration,"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.21 runs one migration"
  end

  test "the v0.1.22 -> v0.1.23 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.22 → v0\.1\.23\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.22 → v0.1.23 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.22 needs no migration"
  end

  test "the v0.1.23 -> v0.1.24 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.23 → v0\.1\.24\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.23 → v0.1.24 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.23 needs no migration"
  end

  test "the v0.1.24 -> v0.1.25 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.24 → v0\.1\.25\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.24 → v0.1.25 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.24 needs no migration"
  end

  test "the v0.1.25 -> v0.1.26 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.25 → v0\.1\.26\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.25 → v0.1.26 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.25 needs no migration"
  end

  test "the v0.1.26 -> v0.1.27 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.26 → v0\.1\.27\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.26 → v0.1.27 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.26 needs no migration"
  end

  test "the v0.1.27 -> v0.1.28 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.27 → v0\.1\.28\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.27 → v0.1.28 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.27 needs no migration"
  end

  test "the v0.1.28 -> v0.1.29 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.28 → v0\.1\.29\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.28 → v0.1.29 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.28 needs no migration"
  end

  test "the v0.1.29 -> v0.1.30 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.29 → v0\.1\.30\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.29 → v0.1.30 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.29 needs no migration"
  end

  test "the v0.1.30 -> v0.1.31 notes in UPGRADING.md and CHANGELOG.md say it has 1 migration" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.30 → v0\.1\.31\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.30 → v0.1.31 note"
    assert_includes upgrading, "It has 1 new migration"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.30 runs 1 migration"
  end

  test "the v0.1.31 -> v0.1.32 notes in UPGRADING.md and CHANGELOG.md say it has 1 migration" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.31 → v0\.1\.32\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.31 → v0.1.32 note"
    assert_includes upgrading, "It has 1 new migration"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.31 runs 1 migration"
  end

  test "the v0.1.32 -> v0.1.33 notes in UPGRADING.md and CHANGELOG.md say it has 1 migration" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.32 → v0\.1\.33\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.32 → v0.1.33 note"
    assert_includes upgrading, "It has 1 new migration"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.32 runs 1 migration"
  end

  test "the v0.1.33 -> v0.1.34 notes in UPGRADING.md and CHANGELOG.md say it has 1 migration" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.33 → v0\.1\.34\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.33 → v0.1.34 note"
    assert_includes upgrading, "It has 1 new migration"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.33 runs 1 migration"
  end

  test "the v0.1.34 -> v0.1.35 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.34 → v0\.1\.35\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.34 → v0.1.35 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.34 runs no migrations"
  end

  test "the v0.1.35 -> v0.1.36 notes in UPGRADING.md and CHANGELOG.md say it has 3 migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.35 → v0\.1\.36\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.35 → v0.1.36 note"
    assert_includes upgrading, "It has 3 new migrations"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.35 runs 3 migrations"
  end

  test "the v0.1.36 -> v0.1.37 notes in UPGRADING.md and CHANGELOG.md say it has 3 migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.36 → v0\.1\.37\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.36 → v0.1.37 note"
    assert_includes upgrading, "It has 3 new migrations,"
    assert_includes upgrading, "20261229150000_add_notification_sound_to_users.rb"
    assert_includes upgrading, "20261229160000_add_message_display_to_users.rb"
    assert_includes upgrading, "20261229163712_add_following_to_thread_participations.rb"
    assert_includes Rails.root.join("CHANGELOG.md").read, "Upgrading from v0.1.36 runs 3 migrations"
  end

  test "the v0.1.37 -> v0.1.38 notes in UPGRADING.md and CHANGELOG.md say it has 2 migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.37 → v0\.1\.38\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.37 → v0.1.38 note"
    assert_includes upgrading, "It has 2 new migrations,"
    assert_includes upgrading, "20261229171742_add_convert_emoticons_to_users.rb"
    assert_includes upgrading, "20261229181437_add_quick_reactions_to_users.rb"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "The upgrade runs 1 migration, `db/migrate/20261229171742_add_convert_emoticons_to_users.rb`"
    assert_includes changelog, "The upgrade runs 1 migration, `db/migrate/20261229181437_add_quick_reactions_to_users.rb`"
    assert_includes changelog, "Upgrading from v0.1.37 runs 2 migrations"
  end

  test "the v0.1.38 -> v0.1.39 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.38 → v0\.1\.39\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.38 → v0.1.39 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.38 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.38 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.39 -> v0.1.40 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.39 → v0\.1\.40\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.39 → v0.1.40 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.39 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.39 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.40 -> v0.1.41 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.40 → v0\.1\.41\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.40 → v0.1.41 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.40 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.40 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.41 -> v0.1.42 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.41 → v0\.1\.42\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.41 → v0.1.42 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.41 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.41 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.42 -> v0.1.43 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.42 → v0\.1\.43\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.42 → v0.1.43 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.42 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.42 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.43 -> v0.1.44 notes in UPGRADING.md and CHANGELOG.md say it has no migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.43 → v0\.1\.44\n\n.*$/]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.43 → v0.1.44 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.43 needs no restore"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.43 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.44 -> v0.1.45 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and DM deletes answer 403" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.44 → v0\.1\.45\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.44 → v0.1.45 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.44 needs no restore"
    assert_includes upgrading, "`repliers`"
    assert_includes upgrading, "**403**"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.44 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.45 -> v0.1.46 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and edited_at is additive" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.45 → v0\.1\.46\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.45 → v0.1.46 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.45 needs no restore"
    assert_includes upgrading, "`edited_at`"
    assert_includes upgrading, "bot reads leave it out"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.45 runs no migrations and changes no data"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.46 -> v0.1.47 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and no API change" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.46 → v0\.1\.47\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.46 → v0.1.47 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.46 needs no restore"
    assert_includes upgrading, "No API change"
    assert_includes upgrading, "Bots see no change"
    changelog = Rails.root.join("CHANGELOG.md").read
    assert_includes changelog, "Upgrading from v0.1.46 runs no migrations and changes no data"
    assert_includes changelog, "There is no API change"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.47 -> v0.1.48 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and no API change" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.47 → v0\.1\.48\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.47 → v0.1.48 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.47 needs no restore"
    assert_includes upgrading, "No API change"
    assert_includes upgrading, "Bots see no change"
    changelog = Rails.root.join("CHANGELOG.md").read[/^## \[0\.1\.48\].*?(?=^## \[)/m]
    assert_not_nil changelog, "CHANGELOG.md should have a [0.1.48] section"
    assert_includes changelog, "Upgrading from v0.1.47 runs no migrations and changes no data"
    assert_includes changelog, "There is no API change"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.48 -> v0.1.49 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and no API change" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.48 → v0\.1\.49\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.48 → v0.1.49 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.48 needs no restore"
    assert_includes upgrading, "No API change"
    assert_includes upgrading, "Bots see no change"
    changelog = Rails.root.join("CHANGELOG.md").read[/^## \[0\.1\.49\].*?(?=^## \[)/m]
    assert_not_nil changelog, "CHANGELOG.md should have a [0.1.49] section"
    assert_includes changelog, "Upgrading from v0.1.48 runs no migrations and changes no data"
    assert_includes changelog, "There is no API change"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.49 -> v0.1.50 notes in UPGRADING.md and CHANGELOG.md say it has no migrations and no API change" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.49 → v0\.1\.50\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.49 → v0.1.50 note"
    assert_includes upgrading, "It has no migrations"
    assert_includes upgrading, "rolling back to v0.1.49 needs no restore"
    assert_includes upgrading, "No API change"
    assert_includes upgrading, "Bots see no change"
    changelog = Rails.root.join("CHANGELOG.md").read[/^## \[0\.1\.50\].*?(?=^## \[)/m]
    assert_not_nil changelog, "CHANGELOG.md should have a [0.1.50] section"
    assert_includes changelog, "Upgrading from v0.1.49 runs no migrations and changes no data"
    assert_includes changelog, "There is no API change"
    assert_includes changelog, "the Android and iOS apps need no new build"
  end

  test "the v0.1.50 -> v0.1.51 notes in UPGRADING.md and CHANGELOG.md name the notification previews and emoji alias migrations" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.50 → v0\.1\.51\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.50 → v0.1.51 note"
    assert_includes upgrading, "It has 2 new migrations,"
    assert_includes upgrading, "20261231094217_add_notification_previews_to_users.rb"
    assert_includes upgrading, "20261231152317_add_alias_targets_to_custom_emojis.rb"
    assert_includes upgrading, "db:rollback:primary STEP=2"
    assert_includes upgrading, "notification_previews"
    assert_includes upgrading, "alias_for"
    changelog = Rails.root.join("CHANGELOG.md").read[/^## \[0\.1\.51\].*?(?=^## \[)/m]
    assert_not_nil changelog, "CHANGELOG.md should have a [0.1.51] section"
    assert_includes changelog, "Upgrading from v0.1.50 runs 2 migrations"
    assert_includes changelog, "the Android and iOS apps need no new build"
    assert_includes changelog, "1 migration: `20261231094217_add_notification_previews_to_users.rb`"
    assert_includes changelog, "1 migration: `20261231152317_add_alias_targets_to_custom_emojis.rb`"
    assert_equal 2, migration_versions.count { |version| version > V0150_NEWEST_MIGRATION && version <= V0151_NEWEST_MIGRATION }
  end

  test "the v0.1.51 -> main note in UPGRADING.md and the Unreleased CHANGELOG name the display name migration" do
    upgrading = Rails.root.join("UPGRADING.md").read[/^### v0\.1\.51 → main\n\n.*?(?=^### |\z)/m]
    assert_not_nil upgrading, "UPGRADING.md should have a v0.1.51 → main note"
    assert_includes upgrading, "Until v0.1.52 is released"
    assert_includes upgrading, "It has 1 new migration,"
    assert_includes upgrading, "20261231163847_add_display_name_to_users.rb"
    assert_includes upgrading, "db:rollback:primary STEP=1"
    assert_includes upgrading, "display_name"
    assert_includes upgrading, "shown_name"
    changelog = Rails.root.join("CHANGELOG.md").read[/^## \[Unreleased\].*?(?=^## \[)/m]
    assert_includes changelog, "1 migration: `20261231163847_add_display_name_to_users.rb`"
    assert_equal "20261231163847", migration_versions.max
  end

  private

  def migration_versions
    Rails.root.glob("db/migrate/*.rb").map { |path| path.basename.to_s[/\A\d+/] }
  end
end
