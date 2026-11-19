require "test_helper"

# SlackImport on a generated export: queries must grow with the messages
# created, not with the members of a channel or the messages already there.
# SLACK_IMPORT_BENCH=1 runs the 10,000-message, 50-channel export and prints
# the time it takes.
class SlackImportScaleTest < ActionDispatch::IntegrationTest
  # Writes an export of +channels+ channels with +per_channel+ messages each,
  # over +members+ people (every one in every channel), into +dir+. Every
  # fifth message is a thread reply, every seventh has reactions, every
  # eleventh mentions someone, every thirteenth has a file, and each channel
  # starts with a join.
  def generate_export(dir, channels:, per_channel:, members:)
    users = (1..members).map do |i|
      { id: "U#{i}", name: "person#{i}", real_name: "Person #{i}", profile: { real_name: "Person #{i}", email: "person#{i}@scale.example.com" } }
    end
    users << { id: "U0DELETED", name: "gone", deleted: true, profile: { real_name: "Gone Person" } }
    users << { id: "B1", name: "ci", is_bot: true, profile: { real_name: "CI", bot_id: "B1" } }
    File.write("#{dir}/users.json", JSON.generate(users))

    member_ids = users.first(members).pluck(:id)
    File.write("#{dir}/channels.json", JSON.generate((1..channels).map do |c|
      { id: "C#{c}", name: "scale-#{c}", members: member_ids, purpose: { value: "Channel #{c}" } }
    end))

    base = 1_700_000_000
    (1..channels).each do |c|
      FileUtils.mkdir("#{dir}/scale-#{c}")
      roots = []
      messages = [ { type: "message", subtype: "channel_join", ts: "#{base}.000000", user: "U1", text: "<@U1> has joined the channel" } ]
      (1..per_channel).each do |i|
        ts = "#{base + i * 60}.#{format("%06d", c)}"
        author = i % 17 == 0 ? "U0DELETED" : member_ids[i % members]
        message = { type: "message", ts: ts, user: author, text: "Message *#{i}* in <#C#{c}> with a <https://example.com/#{i}|link>" }
        message = message.merge(subtype: "bot_message", bot_id: "B1", username: "ci").except(:user) if i % 19 == 0
        if i % 5 == 0 && roots.any?
          message[:thread_ts] = roots.sample(random: Random.new(i))
        else
          roots << ts
        end
        message[:reactions] = [ { name: "+1", users: member_ids.first(3), count: 3 }, { name: "parrot", users: [ "U1" ], count: 1 } ] if i % 7 == 0
        message[:text] += " cc <@#{member_ids[(i + 1) % members]}>" if i % 11 == 0
        message[:files] = [ { id: "F#{c}-#{i}", name: "file-#{i}.pdf", mode: "hosted" } ] if i % 13 == 0
        messages << message
      end
      messages.each_slice(100).with_index do |day, d|
        File.write("#{dir}/scale-#{c}/2024-01-#{format("%02d", d + 1)}.json", JSON.generate(day))
      end
    end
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
