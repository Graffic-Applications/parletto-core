require "test_helper"
require "rake"

class ParlettoFeedbackListTaskTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:feedback:list")
    @user = users(:one)
    @organization = organizations(:one)
  end

  def run_task(*args)
    capture_io do
      Rake::Task["parletto:feedback:list"].reenable
      Rake::Task["parletto:feedback:list"].invoke(*args)
    end
  end

  def feedback(body, created_at, **attributes)
    FeedbackItem.create!(user: @user, organization: @organization, body: body, created_at: created_at, **attributes)
  end

  test "prints the last 7 days by default, oldest first, one block each" do
    feedback("Too old", 8.days.ago)
    feedback("The thread panel didn't open.", 2.days.ago,
      page_url: "https://chat.example.com/organizations/1/channels/2", app_version: "0.1.3+unreleased",
      revision: "9f9baa1", user_agent: "Mozilla/5.0 (iPhone)")
    newest = feedback("Dark mode, please.\nThanks!", 1.hour.ago)

    out, = run_task

    assert_match(/\A2 feedback items since /, out)
    assert_no_match(/Too old/, out)
    assert_operator out.index("thread panel"), :<, out.index("Dark mode")
    assert_includes out, "Organization: #{@organization.name}\n" \
      "Page: https://chat.example.com/organizations/1/channels/2\n" \
      "Version: 0.1.3+unreleased (9f9baa1)\n" \
      "Browser: Mozilla/5.0 (iPhone)\n" \
      "The thread panel didn't open."
    assert_includes out, "##{newest.id} #{newest.created_at.iso8601} #{@user.name} <#{@user.email}>\n"
    assert_includes out, "Page: -\nVersion: -\nBrowser: -\nDark mode, please.\nThanks!"
  end

  test "SINCE takes a number of days or an ISO date" do
    feedback("Ten days ago", 10.days.ago)
    feedback("Yesterday", 1.day.ago)

    out, = run_task("14d")
    assert_match(/\A2 feedback items/, out)

    out, = run_task(3.days.ago.to_date.iso8601)
    assert_match(/\A1 feedback item since/, out)
    assert_includes out, "Yesterday"
    assert_no_match(/Ten days ago/, out)
  end

  test "an unreadable SINCE stops with how to write it" do
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) do
        Rake::Task["parletto:feedback:list"].reenable
        Rake::Task["parletto:feedback:list"].invoke("last week")
      end
    end
    assert_not error.success?
    assert_match(/SINCE must be an ISO date/, err)
  end

  test "says so when there is nothing" do
    out, = run_task
    assert_match(/\A0 feedback items since/, out)
  end
end
