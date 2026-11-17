require "test_helper"

# A full disk fails every new SQLite connection (PCORE-480)
class DatabaseUnwritableTest < ActionDispatch::IntegrationTest
  test "the login page shows the 500 page instead of a redirect loop" do
    full = ->(*) { raise ActiveRecord::StatementInvalid, "SQLite3::CantOpenException: unable to open database file" }

    User.stub(:none?, full) do
      # handle_standard_error re-raises in test, so answer as production does
      Rails.stub(:env, ActiveSupport::EnvironmentInquirer.new("production")) do
        get "/login", headers: { "Accept" => "text/html" }
      end
    end

    assert_response :internal_server_error
    assert_equal File.read(Rails.public_path.join("500.html")), response.body
  end
end
