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

  test "the React layout puts the version on the body for the settings footer" do
    Parletto.stub(:version, "#{Parletto::VERSION}+unreleased") do
      get login_path
    end

    assert_select "body[data-parletto-version=?]", "#{Parletto::VERSION}+unreleased"
  end

  private

  def with_changelog(content)
    file = Tempfile.new([ "CHANGELOG", ".md" ])
    file.write(content)
    file.close
    yield file.path
  ensure
    file&.unlink
  end
end
