require "test_helper"
require "rake"

# PCORE-275
class ParlettoTwoFactorResetTaskTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:two_factor:reset")
    @user = users(:one)
  end

  def run_task(*args)
    capture_io do
      Rake::Task["parletto:two_factor:reset"].reenable
      Rake::Task["parletto:two_factor:reset"].invoke(*args)
    end
  end

  # Runs a task that is expected to abort and returns [SystemExit, stderr].
  def run_failing_task(*args)
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) do
        Rake::Task["parletto:two_factor:reset"].reenable
        Rake::Task["parletto:two_factor:reset"].invoke(*args)
      end
    end
    [ error, err ]
  end

  def enable_two_factor(user)
    user.start_two_factor_setup!
    user.enable_two_factor!(ROTP::TOTP.new(user.reload.otp_secret).now)
  end

  test "turns two-factor sign-in off and removes the recovery codes" do
    enable_two_factor(@user)
    assert @user.reload.two_factor_enabled?
    assert_equal 10, @user.recovery_codes_remaining

    out, = run_task(@user.email)

    @user.reload
    assert_not @user.two_factor_enabled?
    assert_empty @user.otp_recovery_code_digests
    assert_nil @user.otp_secret
    assert_equal "Two-factor sign-in is now off for #{@user.email}. " \
      "They sign in with their password and can set it up again in Settings → About Me.", out.strip
  end

  test "finds the user whatever the case of the email, like sign-in" do
    enable_two_factor(@user)

    run_task(" #{@user.email.upcase} ")

    assert_not @user.reload.two_factor_enabled?
  end

  test "exits nonzero for an unknown email and changes nobody" do
    enable_two_factor(@user)
    other = users(:two)
    enable_two_factor(other)

    error, err = run_failing_task("nobody@example.com")

    assert_not error.success?
    assert_includes err, "No user with email nobody@example.com."
    assert @user.reload.two_factor_enabled?
    assert other.reload.two_factor_enabled?
    assert_equal 10, @user.recovery_codes_remaining
  end

  test "exits nonzero for a deleted account" do
    enable_two_factor(@user)
    @user.update_column(:deleted_at, Time.current)

    error, err = run_failing_task(@user.email)

    assert_not error.success?
    assert_includes err, "No user with email #{@user.email}."
    assert @user.reload.two_factor_enabled?
  end

  test "exits nonzero when two-factor sign-in is already off" do
    error, err = run_failing_task(@user.email)

    assert_not error.success?
    assert_includes err, "Two-factor sign-in is already off for #{@user.email}."
  end

  test "exits nonzero with usage when the email is missing" do
    error, err = run_failing_task

    assert_not error.success?
    assert_includes err, 'Usage: bin/rails "parletto:two_factor:reset[person@example.com]"'
  end
end
