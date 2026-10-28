require "test_helper"
require "rake"

class ParlettoImportParlettoTaskTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:import:parletto")
    source = organizations(:one)
    general = source.channels.create!(name: "General", kind: :public_channel)
    general.messages.create!(user: users(:one), content: "<div>Hello</div>")
    @file = Tempfile.new([ "parletto-export", ".json" ])
    @file.write(OrganizationExport.new(organization: source, user: users(:one), base_url: "http://localhost").to_json)
    @file.flush
  end

  teardown do
    @file.close!
    ENV.delete("IMPORT_KEEP_OWNERS")
  end

  def invoke(*args)
    Rake::Task["parletto:import:parletto"].reenable
    Rake::Task["parletto:import:parletto"].invoke(*args)
  end

  # Runs a task that is expected to abort and returns [SystemExit, stderr].
  def run_failing_task(*args)
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) { invoke(*args) }
    end
    [ error, err ]
  end

  test "imports the export and prints a summary with the demoted owners" do
    out, = capture_io { invoke("test-organization-two", @file.path) }

    assert_includes out, "Imported #{@file.path} into Test Organization Two."
    assert_includes out, "Messages: 1 (0 of them thread replies), 0 already imported"
    assert_includes out, "added as members (run again with IMPORT_KEEP_OWNERS=1"
    assert_includes out, "Test User One <test1@example.com>"
    assert_not users(:one).owner_of?(organizations(:two))
  end

  test "IMPORT_KEEP_OWNERS=1 keeps exported owners as owners" do
    ENV["IMPORT_KEEP_OWNERS"] = "1"
    out, = capture_io { invoke("test-organization-two", @file.path) }

    assert_includes out, "kept as owners"
    assert users(:one).owner_of?(organizations(:two))
  end

  test "exits nonzero with a message when the file is missing" do
    error, err = run_failing_task("test-organization-two", "/no/such/export.json")

    assert_not error.success?
    assert_includes err, "/no/such/export.json is not a file"
  end

  test "exits nonzero with usage when the arguments are missing" do
    error, err = run_failing_task

    assert_not error.success?
    assert_includes err, 'Usage: bin/rails "parletto:import:parletto[ORG_SLUG,/path/to/parletto-<slug>-<date>.json]"'
  end

  test "exits nonzero for an unknown organization" do
    error, err = run_failing_task("nope", @file.path)

    assert_not error.success?
    assert_includes err, "No organization with slug nope."
  end
end
