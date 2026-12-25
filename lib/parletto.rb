module Parletto
  # The latest release in CHANGELOG.md. Bump it when cutting a release
  # (CONTRIBUTING.md → Releasing); test/lib/parletto_version_test.rb checks it.
  # Exports record it and imports compare it, so it stays a plain release number.
  VERSION = "0.1.20"

  # The version to show people: VERSION on a release, "0.1.2+unreleased" on a
  # build of main after it. A release tag has an empty `## [Unreleased]` section
  # in CHANGELOG.md; main has entries there. The changelog is in the Docker
  # image, so this works without .git. Settings and parletto:doctor show it
  # with the commit, see full_version.
  def self.version
    @version ||= version_for(Rails.root.join("CHANGELOG.md"))
  end

  def self.version_for(changelog)
    unreleased = File.read(changelog)[/^## \[Unreleased\]\n(.*?)(?=^## \[)/m, 1] if File.exist?(changelog)
    unreleased.blank? ? VERSION : "#{VERSION}+unreleased"
  end

  # Where "Report a problem" in Settings sends people: a new issue from
  # .github/ISSUE_TEMPLATE/bug_report.md. A hosted service can point it at its
  # own support page with PARLETTO_REPORT_PROBLEM_URL.
  REPORT_PROBLEM_URL = "https://github.com/Graffic-Applications/parletto-core/issues/new?template=bug_report.md"

  def self.report_problem_url
    ENV["PARLETTO_REPORT_PROBLEM_URL"].presence || REPORT_PROBLEM_URL
  end

  # What the Dockerfile records at build time in BUILD_INFO, one key=value
  # per line: revision (the PARLETTO_REVISION build arg, empty when the build
  # was not given one) and node (the Node.js that built the front end).
  def self.build_info
    @build_info ||= build_info_from(Rails.root.join("BUILD_INFO"))
  end

  def self.build_info_from(path)
    return {} unless File.exist?(path)

    File.readlines(path, chomp: true).filter_map { |line| line.split("=", 2) if line.include?("=") }
      .to_h.transform_values(&:strip).compact_blank
  end

  # The commit this runs, as a short sha: PARLETTO_REVISION at runtime, the
  # build arg baked into the image, KAMAL_VERSION (the commit Kamal deployed),
  # or git in a checkout. Nil when none is known (an image built without the
  # arg), so people still see the version.
  def self.revision
    return @revision if defined?(@revision)

    kamal = ENV["KAMAL_VERSION"] if ENV["KAMAL_VERSION"].to_s.match?(/\A\h{7,40}\z/)
    @revision = (ENV["PARLETTO_REVISION"].presence || build_info["revision"] || kamal || git_revision)&.first(7)
  end

  def self.git_revision
    return unless Rails.root.join(".git").exist?

    sha = IO.popen([ "git", "-C", Rails.root.to_s, "rev-parse", "HEAD" ], err: File::NULL, &:read).strip
    sha if $?.success? && sha.match?(/\A\h{7,}\z/)
  rescue SystemCallError
    nil
  end

  # The version with the commit, such as "0.1.2+unreleased (9f9baa1)": what
  # Settings and parletto:doctor show, and what a bug report needs.
  def self.full_version
    revision ? "#{version} (#{revision})" : version
  end

  # What a running page compares against the server to tell that Parletto
  # was redeployed under it (PCORE-714): the layout's parletto-build meta tag
  # and the X-Parletto-Build header on every /api/v1 response. The full
  # version with the commit; without a commit (an image built without
  # PARLETTO_REVISION, outside Kamal) a digest of the Vite manifest stands in,
  # which changes whenever the front end does.
  def self.build_id
    @build_id ||= revision ? full_version : [ version, assets_digest ].compact.join(" ")
  end

  def self.assets_digest
    manifest = ViteRuby.config.manifest_paths.find(&:exist?) if defined?(ViteRuby)
    "assets #{Digest::SHA256.file(manifest).hexdigest.first(7)}" if manifest
  end
end
