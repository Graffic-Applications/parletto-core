require "test_helper"
require "open3"

# config/application.rb checks PARLETTO_SIGNUP while the app loads, so this
# boots a separate process instead of the already loaded test app.
class SignupConfigTest < ActiveSupport::TestCase
  test "a bad PARLETTO_SIGNUP exits at boot with one line and no backtrace" do
    output, status = Open3.capture2e(
      { "PARLETTO_SIGNUP" => "closed", "RAILS_ENV" => "test" },
      RbConfig.ruby, "-e", 'require "./config/application"',
      chdir: Rails.root.to_s
    )

    assert_not status.success?
    assert_includes output.lines.map(&:strip),
      'PARLETTO_SIGNUP must be open or invite_only, got "closed". Fix it in .env (or -e) and restart.'
    assert_no_match(/application\.rb:\d+/, output)
  end
end
