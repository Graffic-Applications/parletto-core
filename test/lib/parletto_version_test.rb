require "test_helper"

# Parletto::VERSION is bumped with CHANGELOG.md at release (see
# CONTRIBUTING.md → Releasing). Parletto.version is what the app shows: the
# settings sidebar and parletto:doctor.
class ParlettoVersionTest < ActionDispatch::IntegrationTest
  test "Parletto::VERSION is the newest release heading in CHANGELOG.md" do
    newest = Rails.root.join("CHANGELOG.md").read[/^## \[(\d+\.\d+\.\d+)\]/, 1]

    assert_equal newest, Parletto::VERSION,
      "CHANGELOG.md's newest release is #{newest}, so bump Parletto::VERSION in lib/parletto.rb"
  end

  test "a release, with an empty Unreleased section, shows the plain version" do
    with_changelog(<<~MD) { |path| assert_equal Parletto::VERSION, Parletto.version_for(path) }
      # Changelog

      ## [Unreleased]

      ## [#{Parletto::VERSION}] - 2026-10-22

      ### Fixed

      - Something.
    MD
  end

  test "a build of main, with entries under Unreleased, is marked unreleased" do
    with_changelog(<<~MD) { |path| assert_equal "#{Parletto::VERSION}+unreleased", Parletto.version_for(path) }
      # Changelog

      ## [Unreleased]

      ### Added

      - Something new.

      ## [#{Parletto::VERSION}] - 2026-10-22
    MD
  end

  test "without a changelog the plain version is shown" do
    assert_equal Parletto::VERSION, Parletto.version_for(Rails.root.join("tmp/no-such-CHANGELOG.md"))
  end

  test "this checkout's version follows its changelog" do
    unreleased = Rails.root.join("CHANGELOG.md").read[/^## \[Unreleased\]\n(.*?)(?=^## \[)/m, 1]
    expected = unreleased.blank? ? Parletto::VERSION : "#{Parletto::VERSION}+unreleased"

    assert_equal expected, Parletto.version
  end

  test "the React layout puts the version, commit and report link on the body for the settings footer" do
    Parletto.stub(:version, "#{Parletto::VERSION}+unreleased") do
      Parletto.stub(:revision, "9f9baa1") do
        get login_path
      end
    end

    assert_select "body[data-parletto-version=?]", "#{Parletto::VERSION}+unreleased (9f9baa1)"
    assert_select "body[data-report-problem-url=?]", Parletto::REPORT_PROBLEM_URL
  end

  test "full_version leaves the commit out when none is known" do
    Parletto.stub(:revision, nil) do
      assert_equal Parletto.version, Parletto.full_version
    end
  end

  test "Report a problem opens the bug report template unless the host overrides it" do
    assert_equal "https://github.com/Graffic-Applications/parletto-core/issues/new?template=bug_report.md", Parletto.report_problem_url
    assert Rails.root.join(".github/ISSUE_TEMPLATE/bug_report.md").exist?

    with_env("PARLETTO_REPORT_PROBLEM_URL" => "https://help.example.com") do
      assert_equal "https://help.example.com", Parletto.report_problem_url
    end
  end

  test "BUILD_INFO from the Dockerfile reads as a hash without the blank values" do
    file = Tempfile.new("BUILD_INFO")
    file.write("revision=\nnode=v20.19.2\n")
    file.close

    assert_equal({ "node" => "v20.19.2" }, Parletto.build_info_from(file.path))
    assert_equal({}, Parletto.build_info_from(Rails.root.join("tmp/no-such-BUILD_INFO")))
  ensure
    file&.unlink
  end

  test "the revision comes from PARLETTO_REVISION, then the image, then Kamal, then git" do
    sha = "0123456789abcdef0123456789abcdef01234567"
    Parletto.stub(:git_revision, "fedcba9876543210") do
      with_revision(env: { "PARLETTO_REVISION" => sha, "KAMAL_VERSION" => "aaaaaaaaaaaa" }, build_info: { "revision" => "bbbbbbbbbbbb" }) { assert_equal "0123456", Parletto.revision }
      with_revision(env: { "KAMAL_VERSION" => "aaaaaaaaaaaa" }, build_info: { "revision" => "bbbbbbbbbbbb" }) { assert_equal "bbbbbbb", Parletto.revision }
      with_revision(env: { "KAMAL_VERSION" => "aaaaaaaaaaaa" }) { assert_equal "aaaaaaa", Parletto.revision }
      # Kamal's version of a dirty checkout is not a commit
      with_revision(env: { "KAMAL_VERSION" => "aaaaaaaaaaaa_uncommitted_1234" }) { assert_equal "fedcba9", Parletto.revision }
    end
    Parletto.stub(:git_revision, nil) do
      with_revision { assert_nil Parletto.revision }
    end
  end

  test "the build id is the full version, or the Vite manifest's digest without a commit" do
    with_build_id do
      Parletto.stub(:revision, "9f9baa1") do
        assert_equal "#{Parletto.version} (9f9baa1)", Parletto.build_id
      end
    end

    manifest = Tempfile.new("manifest.json")
    manifest.write('{"react.tsx":{"file":"assets/react-abc.js"}}')
    manifest.close
    digest = Digest::SHA256.file(manifest.path).hexdigest.first(7)
    with_build_id do
      Parletto.stub(:revision, nil) do
        ViteRuby.config.stub(:manifest_paths, [ Pathname("tmp/no-such-manifest.json"), Pathname(manifest.path) ]) do
          assert_equal "#{Parletto.version} assets #{digest}", Parletto.build_id
        end
      end
    end

    with_build_id do
      Parletto.stub(:revision, nil) do
        ViteRuby.config.stub(:manifest_paths, []) do
          assert_equal Parletto.version, Parletto.build_id
        end
      end
    end
  ensure
    manifest&.unlink
  end

  test "a git checkout knows its commit" do
    skip "not a git checkout" unless Rails.root.join(".git").exist?

    assert_match(/\A\h{40}\z/, Parletto.git_revision)
  end

  private

  def with_env(vars)
    previous = vars.keys.to_h { |key| [ key, ENV[key] ] }
    vars.each { |key, value| ENV[key] = value }
    yield
  ensure
    previous.each { |key, value| ENV[key] = value }
  end

  # Parletto.revision is memoized for the process; each case starts fresh.
  def with_revision(env: {}, build_info: {}, &block)
    Parletto.remove_instance_variable(:@revision) if Parletto.instance_variable_defined?(:@revision)
    with_env({ "PARLETTO_REVISION" => nil, "KAMAL_VERSION" => nil }.merge(env)) do
      Parletto.stub(:build_info, build_info, &block)
    end
  ensure
    Parletto.remove_instance_variable(:@revision) if Parletto.instance_variable_defined?(:@revision)
  end

  # Parletto.build_id is memoized for the process too
  def with_build_id
    Parletto.remove_instance_variable(:@build_id) if Parletto.instance_variable_defined?(:@build_id)
    yield
  ensure
    Parletto.remove_instance_variable(:@build_id) if Parletto.instance_variable_defined?(:@build_id)
  end

  def with_changelog(content)
    file = Tempfile.new([ "CHANGELOG", ".md" ])
    file.write(content)
    file.close
    yield file.path
  ensure
    file&.unlink
  end
end
