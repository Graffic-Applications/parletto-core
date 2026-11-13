module Parletto
  # The latest release in CHANGELOG.md. Bump it when cutting a release
  # (CONTRIBUTING.md → Releasing); test/lib/parletto_version_test.rb checks it.
  # Exports record it and imports compare it, so it stays a plain release number.
  VERSION = "0.1.2"

  # The version to show people: VERSION on a release, "0.1.2+unreleased" on a
  # build of main after it. A release tag has an empty `## [Unreleased]` section
  # in CHANGELOG.md; main has entries there. The changelog is in the Docker
  # image, so this works without .git. Settings shows it in the sidebar footer
  # and parletto:doctor on its Version line.
  def self.version
    @version ||= version_for(Rails.root.join("CHANGELOG.md"))
  end

  def self.version_for(changelog)
    unreleased = File.read(changelog)[/^## \[Unreleased\]\n(.*?)(?=^## \[)/m, 1] if File.exist?(changelog)
    unreleased.blank? ? VERSION : "#{VERSION}+unreleased"
  end
end
