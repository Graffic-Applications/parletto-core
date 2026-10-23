require "test_helper"
require "rake"

class ParlettoResetPasswordTaskTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:reset_password")
    @user = users(:one)
  end

  # Returns [stdout, stderr]. A failing task raises SystemExit out of here.
  def run_task(env)
    with_env(env) do
      capture_io do
        Rake::Task["parletto:reset_password"].reenable
        Rake::Task["parletto:reset_password"].invoke
      end
    end
  end

  # Runs a task that is expected to abort and returns [SystemExit, stderr].
  def run_failing_task(env)
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) do
        with_env(env) do
          Rake::Task["parletto:reset_password"].reenable
          Rake::Task["parletto:reset_password"].invoke
        end
      end
    end
    [ error, err ]
  end

  def with_env(vars)
    previous = vars.keys.index_with { |key| ENV[key] }
    vars.each { |key, value| ENV[key] = value }
    yield
  ensure
    previous.each { |key, value| ENV[key] = value }
  end

  def token_from(out)
    out[%r{/passwords/([^/\s]+)/edit}, 1]
  end

  test "prints a reset link that opens the password reset for that user" do
    out, = run_task("EMAIL" => @user.email)

    assert_match %r{\Ahttps?://example\.com/passwords/[^/\s]+/edit\z}, out.lines.last.strip
    assert_equal @user, User.find_by_password_reset_token(token_from(out))
    assert_includes out, "expires in 15 minutes"
  end

  test "the link stops working once the password is changed" do
    out, = run_task("EMAIL" => @user.email)
    token = token_from(out)

    @user.update!(password: "a-new-password", password_confirmation: "a-new-password")

    assert_nil User.find_by_password_reset_token(token)
  end

  test "BASE_URL sets the scheme, host and port of the link" do
    out, = run_task("EMAIL" => @user.email, "BASE_URL" => "http://localhost:3000")

    assert_match %r{\Ahttp://localhost:3000/passwords/[^/\s]+/edit\z}, out.lines.last.strip
  end

  test "ends that user's existing sessions and leaves other users signed in" do
    2.times { @user.sessions.create!(last_seen_at: Time.current) }
    other_session = users(:two).sessions.create!(last_seen_at: Time.current)

    run_task("EMAIL" => @user.email)

    assert_equal 0, @user.sessions.count
    assert Session.exists?(other_session.id)
  end

  test "exits nonzero with a message for an unknown email and signs nobody out" do
    @user.sessions.create!(last_seen_at: Time.current)

    error, err = run_failing_task("EMAIL" => "nobody@example.com")

    assert_not error.success?
    assert_includes err, "No user with email nobody@example.com."
    assert_equal 1, @user.sessions.count
  end

  test "exits nonzero with usage when EMAIL is missing" do
    error, err = run_failing_task("EMAIL" => nil)

    assert_not error.success?
    assert_includes err, "Usage: bin/rails parletto:reset_password EMAIL="
  end
end
