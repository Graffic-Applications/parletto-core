require "test_helper"
require_relative "../test_helpers/synthetic_slack_export"

# SlackImport on a generated export: queries must grow with the messages
# created, not with the members of a channel or the messages already there.
# SLACK_IMPORT_BENCH=1 runs the 10,000-message, 50-channel export and prints
# the time it takes.
class SlackImportScaleTest < ActionDispatch::IntegrationTest
  def generate_export(dir, **options)
    SyntheticSlackExport.write(dir, **options)
  end

  def count_queries
    count = 0
    callback = lambda do |*, payload|
      count += 1 unless payload[:cached] || payload[:name] == "SCHEMA" || payload[:name] == "TRANSACTION"
    end
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record") { yield }
    count
  end

  def seconds
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    yield
    Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
  end

  def import(dir)
    SlackImport.new(organization: organizations(:two), path: dir).run
  end

  test "queries per message stay the same with more members and on a rerun" do
    per_message = [ 3, 12 ].map do |members|
      Dir.mktmpdir do |dir|
        generate_export(dir, channels: 2, per_channel: 60, members: members)
        result = nil
        queries = count_queries { result = import(dir) }
        assert_empty result.channel_errors
        assert_equal 120, result.messages
        queries.fdiv(result.messages)
      ensure
        organizations(:two).channels.where("name LIKE 'scale-%'").find_each(&:destroy)
      end
    end

    puts "\nqueries per message: #{per_message.inspect}" if ENV["SLACK_IMPORT_BENCH"] == "1"
    assert_operator per_message.max, :<, 10, "queries per message: #{per_message.inspect}"
    assert_in_delta per_message.first, per_message.last, 1.5,
                    "4 times the members cost more queries per message: #{per_message.inspect}"
  end

  test "a rerun of a whole export costs a few queries per channel" do
    Dir.mktmpdir do |dir|
      generate_export(dir, channels: 3, per_channel: 40, members: 4)
      import(dir)

      result = nil
      queries = count_queries { result = import(dir) }
      assert_equal 120, result.messages_reused
      assert_operator queries, :<, 3 * 15, "a rerun ran #{queries} queries"
    end
  end

  # Remembers the channels it imported
  class ChannelKeepingImport < SlackImport
    attr_reader :kept_channels

    def import_messages(channel, entries)
      (@kept_channels ||= []) << channel
      super
    end
  end

  test "the messages it built are not kept in memory, by their channel or organization" do
    Dir.mktmpdir do |dir|
      generate_export(dir, channels: 2, per_channel: 30, members: 3)
      organization = organizations(:two)
      import = ChannelKeepingImport.new(organization: organization, path: dir, batch_seconds: 0, batch_pause: 0).run

      assert_equal 60, import.messages
      import.kept_channels.each { |channel| assert_empty channel.association(:messages).target }
      assert_empty organization.association(:channels).target
    end
  end

  test "10,000 messages in 50 channels" do
    skip "set SLACK_IMPORT_BENCH=1 to run" unless ENV["SLACK_IMPORT_BENCH"] == "1"

    Dir.mktmpdir do |dir|
      generate_export(dir, channels: 50, per_channel: 200, members: 20)
      result = nil
      queries = nil
      elapsed = seconds { queries = count_queries { result = import(dir) } }
      assert_empty result.channel_errors
      assert_equal 10_000, result.messages

      rerun_seconds = seconds { import(dir) }
      puts "\n#{ActiveRecord::Base.connection.adapter_name}: 10,000 messages in 50 channels in #{elapsed.round(1)} s, " \
           "#{queries} queries (#{queries.fdiv(10_000).round(1)} per message); rerun in #{rerun_seconds.round(1)} s"
      puts result.summary.lines.first(6).join
    end
  end
end
