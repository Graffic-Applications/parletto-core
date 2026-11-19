require "date"
require "fileutils"
require "json"

# Writes a made-up Slack export, for SlackImportScaleTest and
# script/slack_import_bench.rb: no real export needed.
#
# +channels+ channels with +per_channel+ messages each, over +members+ people
# (every one in every channel), into +dir+. Every fifth message is a thread
# reply, every seventh has reactions, every eleventh mentions someone, every
# thirteenth has a file, every seventeenth is by a deleted user, every
# nineteenth is a bot's, and each channel starts with a join. The same
# arguments always write the same export.
module SyntheticSlackExport
  BASE_TS = 1_700_000_000

  def self.write(dir, channels:, per_channel:, members:)
    users = (1..members).map do |i|
      { id: "U#{i}", name: "person#{i}", real_name: "Person #{i}", profile: { real_name: "Person #{i}", email: "person#{i}@scale.example.com" } }
    end
    users << { id: "U0DELETED", name: "gone", deleted: true, profile: { real_name: "Gone Person" } }
    users << { id: "B1", name: "ci", is_bot: true, profile: { real_name: "CI", bot_id: "B1" } }
    File.write("#{dir}/users.json", JSON.generate(users))

    member_ids = users.first(members).map { |user| user[:id] }
    File.write("#{dir}/channels.json", JSON.generate((1..channels).map do |c|
      { id: "C#{c}", name: "scale-#{c}", members: member_ids, purpose: { value: "Channel #{c}" } }
    end))

    (1..channels).each do |c|
      FileUtils.mkdir("#{dir}/scale-#{c}")
      roots = []
      messages = [ { type: "message", subtype: "channel_join", ts: "#{BASE_TS}.000000", user: "U1", text: "<@U1> has joined the channel" } ]
      (1..per_channel).each do |i|
        ts = "#{BASE_TS + i * 60}.#{format("%06d", c)}"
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
        File.write("#{dir}/scale-#{c}/#{(Date.new(2024, 1, 1) + d).iso8601}.json", JSON.generate(day))
      end
    end
  end
end
