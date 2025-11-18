require "test_helper"

class ApplicationHelperTest < ActionView::TestCase
  include ApplicationHelper

  test "local_time_format converts UTC time to user timezone" do
    # Set timezone to America/Denver (UTC-7)
    Time.zone = "America/Denver"

    # Create a UTC time (3:00 PM UTC = 8:00 AM Denver time)
    utc_time = Time.utc(2025, 11, 18, 15, 0, 0)

    result = local_time_format(utc_time)

    # Should show 8:00 AM in Denver timezone
    assert_match(/8:00 AM/, result)
    assert_no_match(/3:00 PM/, result)
  end

  test "local_time_format uses today format for current day" do
    Time.zone = "America/Denver"
    now = Time.zone.now

    result = local_time_format(now)

    assert_match(/^today at \d+:\d+ (AM|PM)$/, result)
  end

  test "local_time_format uses yesterday format for previous day" do
    Time.zone = "America/Denver"
    yesterday = Time.zone.now - 1.day

    result = local_time_format(yesterday)

    assert_match(/^yesterday at \d+:\d+ (AM|PM)$/, result)
  end

  test "local_time_format uses date format for older dates" do
    Time.zone = "America/Denver"
    old_date = Time.zone.now - 3.days

    result = local_time_format(old_date)

    # Should be in format like "Nov 15 at 8:00 AM"
    assert_match(/^[A-Z][a-z]{2} \d{1,2} at \d+:\d+ (AM|PM)$/, result)
  end

  test "local_time_format respects custom format" do
    Time.zone = "America/Denver"
    time = Time.utc(2025, 11, 18, 15, 30, 0)

    result = local_time_format(time, "%Y-%m-%d %H:%M")

    # Should use custom format in the specified timezone
    assert_equal "2025-11-18 08:30", result
  end

  test "local_time_format handles different timezones correctly" do
    # Test with Pacific Time (UTC-8)
    Time.zone = "America/Los_Angeles"
    utc_time = Time.utc(2025, 11, 18, 16, 0, 0) # 4:00 PM UTC

    result = local_time_format(utc_time)

    # Should show 8:00 AM Pacific (16:00 UTC - 8 hours = 8:00 AM)
    assert_match(/8:00 AM/, result)
  end

  test "local_time_format defaults to UTC when timezone not set" do
    # Reset to UTC
    Time.zone = "UTC"
    utc_time = Time.utc(2025, 11, 18, 15, 0, 0)

    result = local_time_format(utc_time)

    # Should show 3:00 PM (same as UTC since no conversion)
    assert_match(/3:00 PM/, result)
  end

  test "local_time_format returns empty string for nil" do
    assert_equal "", local_time_format(nil)
  end
end
