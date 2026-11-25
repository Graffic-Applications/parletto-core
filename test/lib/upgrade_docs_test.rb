require "test_helper"

# UPGRADING.md and CHANGELOG.md tell a v0.1.2 install how many migrations its
# upgrade runs. bin/upgrade-test checks the same count, but it is not part of
# bin/ci, so a PR that adds a migration could leave both numbers stale (the
# stranger test of PCORE-546 found CHANGELOG.md saying 58 when 60 ran).
class UpgradeDocsTest < ActiveSupport::TestCase
  # The newest migration in v0.1.2 (and v0.1.1, which has the same ones)
  V012_NEWEST_MIGRATION = "20261022090654"

  test "the v0.1.2 -> v0.1.3 migration count in UPGRADING.md and CHANGELOG.md is current" do
    versions = Rails.root.glob("db/migrate/*.rb").map { |path| path.basename.to_s[/\A\d+/] }
    count = versions.count { |version| version > V012_NEWEST_MIGRATION }

    upgrading = Rails.root.join("UPGRADING.md").read[/It has (\d+) new migrations/, 1]
    changelog = Rails.root.join("CHANGELOG.md").read[/(\d+) migrations run on the first boot/, 1]

    assert_equal count.to_s, upgrading, "UPGRADING.md's v0.1.2 → v0.1.3 note should say \"It has #{count} new migrations\""
    assert_equal count.to_s, changelog, "CHANGELOG.md's Unreleased section should say \"#{count} migrations run on the first boot\""
  end
end
