require "test_helper"

# PCORE-202: Parletto::VERSION is bumped with CHANGELOG.md at release (see
# CONTRIBUTING.md → Releasing), and the app shows it in the settings sidebar.
class ParlettoVersionTest < ActionDispatch::IntegrationTest
  test "Parletto::VERSION is the newest release heading in CHANGELOG.md" do
    newest = Rails.root.join("CHANGELOG.md").read[/^## \[(\d+\.\d+\.\d+)\]/, 1]

    assert_equal newest, Parletto::VERSION,
      "CHANGELOG.md's newest release is #{newest}, so bump Parletto::VERSION in lib/parletto.rb"
  end

  test "the React layout puts the version on the body for the settings footer" do
    get login_path

    assert_select "body[data-parletto-version=?]", Parletto::VERSION
  end
end
