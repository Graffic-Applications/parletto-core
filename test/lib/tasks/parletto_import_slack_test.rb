require "test_helper"
require "rake"

class ParlettoImportSlackTaskTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:import:slack")
  end

  def invoke(*args)
    Rake::Task["parletto:import:slack"].reenable
    Rake::Task["parletto:import:slack"].invoke(*args)
  end

  # Runs a task that is expected to abort and returns [SystemExit, stderr].
  def run_failing_task(*args)
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) { invoke(*args) }
    end
    [ error, err ]
  end

  test "imports the export and prints a summary with the created users" do
    out, = capture_io { invoke("test-organization-two", Rails.root.join("test/fixtures/files/slack_export").to_s) }

    assert_includes out, "Imported"
    assert_includes out, "Users: 1 created, 1 reused"
    assert_includes out, "Ben Slack <ben.slack@example.com>"
  end

  test "DRY_RUN=1 prints the summary and saves nothing" do
    out = nil
    ENV["DRY_RUN"] = "1"
    assert_no_difference [ -> { User.count }, -> { Message.count } ] do
      out, = capture_io { invoke("test-organization-two", Rails.root.join("test/fixtures/files/slack_export").to_s) }
    end

    assert_includes out, "Read #{Rails.root.join("test/fixtures/files/slack_export")} for"
    assert_includes out, "Dry run: nothing was saved."
    assert_includes out, "Messages: 15 imported (3 of them thread replies), 0 reused"
  ensure
    ENV.delete("DRY_RUN")
  end

  test "exits nonzero with a message when the path is missing" do
    error, err = run_failing_task("test-organization-two", "/no/such/export")

    assert_not error.success?
    assert_includes err, "/no/such/export is not a directory"
  end

  test "exits nonzero with usage when the arguments are missing" do
    error, err = run_failing_task

    assert_not error.success?
    assert_includes err, "Usage: bin/rails \"parletto:import:slack[ORG_SLUG,/path/to/export]\""
  end

  test "exits nonzero for an unknown organization" do
    error, err = run_failing_task("nope", "/tmp")

    assert_not error.success?
    assert_includes err, "No organization with slug nope."
  end
end
