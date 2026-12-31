require "test_helper"
require "minitest/mock"
require "test_helpers/web_push_test_helper"
require "test_helpers/notification_schedule_test_helper"

# Who gets a Web Push for a new message. Messages go through
# MessageCreationService and ThreadReplyService, as from the API, and the
# enqueued job runs with the push service stubbed.
class WebPushJobTest < ActiveSupport::TestCase
  include ActiveJob::TestHelper
  include MessagesHelper
  include WebPushTestHelper
  include NotificationScheduleTestHelper

  setup do
    # Presence lives in the cache, which is a null store in tests
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new

    @created_objects = []
    @user = create_user("push-author@example.com", "Pat Author")
    @organization = create_organization("Push Org")
    @channel = create_channel("launch")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("push-ana@example.com", "Ana Member")
    @ben = member("push-ben@example.com", "Ben Member")
    # On "Only mentions", so a test of a mention sees just that; those of a
    # plain message set "All messages", the default
    ChannelMembership.where(channel: @channel, user: [ @ana, @ben ]).update_all(notification_level: "mentions")
    @ana_device = subscribe_device(@ana)
    @ben_device = subscribe_device(@ben)
    subscribe_device(@user)
  end

  teardown do
    Rails.cache = @cache
  end

  test "a DM pushes to the other member with the sender as title" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)

    pushes = deliver { post("<div>Got a minute?</div>", channel: dm) }

    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    message = dm.messages.last
    assert_equal({
      "title" => "Pat Author",
      "body" => "Got a minute?",
      "tag" => "channel-#{dm.id}",
      "url" => "/organizations/#{@organization.id}/channels/#{dm.id}?message=#{message.id}",
      "organization_id" => @organization.id, "channel_id" => dm.id, "message_id" => message.id,
      "badge" => 1
    }, push_payload(pushes.sole))
  end

  test "a push names the sender by their display name when they set one" do
    @user.update!(display_name: "Pat")
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    @channel.channel_memberships.where(user: @ana).update_all(notification_level: "all")

    dm_pushes = deliver { post("<div>Got a minute?</div>", channel: dm) }
    channel_pushes = deliver { post("<div>Shipping today</div>") }

    assert_equal "Pat", push_payload(dm_pushes.sole)["title"]
    assert_equal "Pat: Shipping today", push_payload(channel_pushes.find { |push| push.url == @ana_device.endpoint })["body"]
  end

  # For the installed web app's icon (PCORE-726), as the iOS app's badge
  test "the push carries the recipient's unread total as the badge" do
    other = create_channel("other")
    ChannelMembership.create!(user: @ana, channel: other, unread_count: 4)

    pushes = deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    assert_equal 5, push_payload(pushes.sole)["badge"]
  end

  test "a DM from someone the recipient blocked pushes nothing to them" do
    dm = Channel.find_or_create_dm([ @ana.id, @ben.id ], @organization)
    UserBlock.create!(blocker: @ben, blocked: @ana)

    assert_empty deliver { post("<div>Hello?</div>", channel: dm, user: @ana) }
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>Hi</div>", channel: dm, user: @ben) }.map(&:url)
  end

  test "a DM from an owner still pushes to someone who blocked them" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    UserBlock.create!(blocker: @ana, blocked: @user)

    assert_equal [ @ana_device.endpoint ], deliver { post("<div>About your report</div>", channel: dm) }.map(&:url)
  end

  test "an @mention pushes to the mentioned member only, titled as a mention" do
    pushes = deliver { post("<div>#{chip('@Ana Member')} can you review?</div>") }

    message = @channel.messages.last
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    assert_equal({
      "title" => "Pat Author mentioned you in launch",
      "body" => "@Ana Member can you review?",
      "tag" => "mention-#{message.id}",
      "url" => "/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{message.id}",
      "organization_id" => @organization.id, "channel_id" => @channel.id, "message_id" => message.id,
      "badge" => 1
    }, push_payload(pushes.sole))
  end

  test "a mention keeps its own tag, which a later plain post in the channel doesn't replace" do
    all_messages(@ana, @ben)

    mention = deliver { post("<div>#{chip('@Ana Member')} can you check?</div>") }
    plain = deliver { post("<div>Ship at 3pm</div>") }

    # The same message is a mention for Ana and a plain post for Ben
    mention_id = @channel.messages.order(:id).last(2).first.id
    by_device = mention.to_h { |push| [ push.url, push_payload(push) ] }
    assert_equal "mention-#{mention_id}", by_device[@ana_device.endpoint]["tag"]
    assert_equal "Pat Author mentioned you in launch", by_device[@ana_device.endpoint]["title"]
    assert_equal "channel-#{@channel.id}", by_device[@ben_device.endpoint]["tag"]
    assert_equal "launch", by_device[@ben_device.endpoint]["title"]
    assert_equal [ "channel-#{@channel.id}" ], plain.map { |push| push_payload(push)["tag"] }.uniq
  end

  test "@channel, a group and a keyword push as mentions" do
    group = UserGroup.create!(organization: @organization, name: "Reviewers", handle: "reviewers")
    group.member_ids = [ @ben.id ]
    NotificationKeyword.create!(user: @ana, keyword: "deploy")

    channel_wide = deliver { post("<div>Heads up @channel</div>") }
    grouped = deliver { post("<div>@reviewers have a look</div>") }
    keyword = deliver { post("<div>Starting the deploy</div>") }

    (channel_wide + grouped + keyword).each do |push|
      assert_match(/\Amention-\d+\z/, push_payload(push)["tag"])
      assert_equal "Pat Author mentioned you in launch", push_payload(push)["title"]
    end
    assert_equal 2, channel_wide.size
    assert_equal [ @ben_device.endpoint ], grouped.map(&:url)
    assert_equal [ @ana_device.endpoint ], keyword.map(&:url)
  end

  test "a mention in a DM is tagged and titled like any DM message" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)

    pushes = deliver { post("<div>#{chip('@Ana Member')} you there?</div>", channel: dm) }

    payload = push_payload(pushes.sole)
    assert_equal "channel-#{dm.id}", payload["tag"]
    assert_equal "Pat Author", payload["title"]
  end

  test "a mention in a thread reply has its own tag, apart from the thread's" do
    root = post("<div>Release notes</div>", user: @ana)

    pushes = deliver { reply(root, "<div>#{chip('@Ben Member')} take a look</div>") }

    reply_message = Message.where(thread_root_id: root.id).last
    by_device = pushes.to_h { |push| [ push.url, push_payload(push) ] }
    assert_equal "mention-#{reply_message.id}", by_device[@ben_device.endpoint]["tag"]
    assert_equal "Pat Author mentioned you in launch", by_device[@ben_device.endpoint]["title"]
    assert_equal "thread-#{root.id}", by_device[@ana_device.endpoint]["tag"]
  end

  test "@channel pushes to every member but the author" do
    pushes = deliver { post("<div>Heads up @channel</div>") }

    assert_equal [ @ana_device, @ben_device ].map(&:endpoint).sort, pushes.map(&:url).sort
  end

  test "@here pushes to nobody, since only members with Parletto open are mentioned" do
    Presence.connect(@organization.id, @ana.id, "ana-tab")

    pushes = deliver { post("<div>@here standup?</div>") }

    assert_equal 1, Mention.where(user: @ana).count
    assert_empty pushes
  end

  test "a notification keyword pushes to the member who has it" do
    NotificationKeyword.create!(user: @ben, keyword: "deploy")

    pushes = deliver { post("<div>Starting the Deploy now</div>") }

    assert_equal [ @ben_device.endpoint ], pushes.map(&:url)
  end

  test "a mention in a thread reply links to the thread" do
    root = post("<div>Release notes</div>")

    pushes = deliver { reply(root, "<div>#{chip('@Ben Member')} take a look</div>") }

    reply_message = Message.where(thread_root_id: root.id).last
    assert_equal "/organizations/#{@organization.id}/channels/#{@channel.id}/threads/#{root.id}?message=#{reply_message.id}",
      push_payload(pushes.sole)["url"]
  end

  test "a thread reply pushes to the root's author, per thread and linking to the thread" do
    root = post("<div>Release notes</div>", user: @ana)

    pushes = deliver { reply(root, "<div>Looks good</div>") }

    reply_message = Message.where(thread_root_id: root.id).last
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    assert_equal({
      "title" => "launch",
      "body" => "Pat Author: Looks good",
      "tag" => "thread-#{root.id}",
      "url" => "/organizations/#{@organization.id}/channels/#{@channel.id}/threads/#{root.id}?message=#{reply_message.id}",
      "organization_id" => @organization.id, "channel_id" => @channel.id, "message_id" => reply_message.id,
      "thread_root_id" => root.id,
      "badge" => 0
    }, push_payload(pushes.sole))
  end

  test "a thread reply pushes to earlier repliers, not to members who only got a participation for the badge" do
    root = post("<div>Release notes</div>")
    reply(root, "<div>On it</div>", user: @ben)
    # The first reply gave every channel member an unmuted participation
    assert ThreadParticipation.exists?(user: @ana, root_message: root, muted: false)

    pushes = deliver { reply(root, "<div>Thanks</div>") }

    assert_equal [ @ben_device.endpoint ], pushes.map(&:url)
  end

  test "a reply deleted since doesn't make its author a participant" do
    root = post("<div>Release notes</div>")
    reply(root, "<div>On it</div>", user: @ben)
    Message.where(thread_root_id: root.id, user: @ben).update_all(deleted_at: Time.current)

    assert_empty deliver { reply(root, "<div>Thanks</div>") }
  end

  # Following a thread means getting its reply notifications (PCORE-487)
  test "a member the root mentions gets a push for a later reply" do
    root = post("<div>#{chip('@Ana Member')} release notes</div>")

    pushes = deliver { reply(root, "<div>On it</div>", user: @ben) }

    ana = pushes.select { |push| push.url == @ana_device.endpoint }
    assert_equal "thread-#{root.id}", push_payload(ana.sole)["tag"]
  end

  test "a member a reply mentions gets a push for the next reply, not for an earlier one" do
    root = post("<div>Release notes</div>")
    first = reply(root, "<div>First</div>").message
    reply(root, "<div>#{chip('@Ana Member')} see above</div>")

    assert_empty capture_pushes { WebPushJob.perform_now(first) }
    assert_equal [ @ana_device.endpoint ], deliver { reply(root, "<div>Third</div>") }.map(&:url)
  end

  test "a member mentioned by @channel in a thread gets a push for its next reply" do
    root = post("<div>Release notes</div>")
    reply(root, "<div>Heads up @channel</div>")

    pushes = deliver { reply(root, "<div>Third</div>") }

    assert_equal [ @ana_device.endpoint, @ben_device.endpoint ].sort, pushes.map(&:url).sort
  end

  test "a follower who muted the thread gets no push for a reply" do
    root = post("<div>#{chip('@Ana Member')} release notes</div>")
    ThreadParticipation.find_or_create_by!(user: @ana, root_message: root).update!(muted: true)

    assert_not_includes deliver { reply(root, "<div>On it</div>", user: @ben) }.map(&:url), @ana_device.endpoint
  end

  test "the person behind an app's root gets no push for its replies" do
    root = @channel.messages.create!(user: @ana, app_name: "CI", content: "<div>Build failed</div>")

    assert_empty deliver { reply(root, "<div>Looking</div>") }
  end

  test "a mentioning reply since deleted no longer gets its member a push" do
    root = post("<div>Release notes</div>")
    mention = reply(root, "<div>#{chip('@Ana Member')} see above</div>").message
    mention.update!(deleted_at: Time.current)

    assert_empty deliver { reply(root, "<div>Third</div>") }
  end

  test "a participant who muted the thread gets no push for a reply" do
    root = post("<div>Release notes</div>", user: @ana)
    ThreadParticipation.find_or_create_by!(user: @ana, root_message: root).update!(muted: true)

    assert_empty deliver { reply(root, "<div>Looks good</div>") }
  end

  test "a participant's channel notification level doesn't stop a thread push" do
    root = post("<div>Release notes</div>", user: @ana)
    membership = @ana.channel_memberships.find_by(channel: @channel)

    %w[mentions nothing muted].each do |level|
      membership.update!(notification_level: level)
      assert_equal [ @ana_device.endpoint ], deliver { reply(root, "<div>#{level}</div>") }.map(&:url), level
    end
  end

  test "the reply's author and a participant with Parletto open get no push" do
    root = post("<div>Release notes</div>", user: @ana)
    reply(root, "<div>On it</div>", user: @ben)
    Presence.connect(@organization.id, @ben.id, "ben-tab")

    assert_empty deliver { reply(root, "<div>Adding one more</div>", user: @ana) }
  end

  # An installed PWA switched away from keeps its cable alive
  test "a thread reply pushes to the root's author whose only open page is hidden" do
    root = post("<div>Release notes</div>", user: @ana)
    Presence.connect(@organization.id, @ana.id, "ana-phone", visible: false)

    assert_equal [ @ana_device.endpoint ], deliver { reply(root, "<div>On it</div>", user: @ben) }.map(&:url)

    Presence.connect(@organization.id, @ana.id, "ana-phone", visible: true)
    assert_empty deliver { reply(root, "<div>Done</div>", user: @ben) }
  end

  test "a hidden page gets the push for a DM or mention, a visible one elsewhere stops it" do
    Presence.connect(@organization.id, @ana.id, "ana-phone", visible: false)
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)

    assert_equal [ @ana_device.endpoint ], deliver { post("<div>hey</div>", channel: dm) }.map(&:url)
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} hi</div>") }.map(&:url)

    Presence.connect(@organization.id, @ana.id, "ana-desktop")
    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }
  end

  test "a mentioned participant gets one push, not two" do
    root = post("<div>Release notes</div>", user: @ana)

    pushes = deliver { reply(root, "<div>#{chip('@Ana Member')} have a look</div>") }

    assert Mention.exists?(user: @ana)
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
  end

  test "a reply in a DM thread pushes once to the other member" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    root = post("<div>Got a minute?</div>", channel: dm, user: @ana)

    pushes = deliver { reply(root, "<div>Sure</div>") }

    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    assert_equal "thread-#{root.id}", push_payload(pushes.sole)["tag"]
  end

  test "a plain channel message pushes to the members on All messages, titled with the channel" do
    all_messages(@ana)

    pushes = deliver { post("<div>Morning all</div>") }

    message = @channel.messages.last
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    assert_equal({
      "title" => "launch",
      "body" => "Pat Author: Morning all",
      "tag" => "channel-#{@channel.id}",
      "url" => "/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{message.id}",
      "organization_id" => @organization.id, "channel_id" => @channel.id, "message_id" => message.id,
      "badge" => 1
    }, push_payload(pushes.sole))
  end

  test "a plain channel message pushes to nobody on Only mentions or muted" do
    @ben.channel_memberships.find_by(channel: @channel).update!(notification_level: "muted")

    assert_empty deliver { post("<div>Morning all</div>") }
  end

  test "a plain channel message doesn't push to a member on All messages with Parletto open" do
    all_messages(@ana, @ben)
    Presence.connect(@organization.id, @ana.id, "ana-tab")

    assert_equal [ @ben_device.endpoint ], deliver { post("<div>Morning all</div>") }.map(&:url)
  end

  test "a plain channel message pushes to a member on All messages whose only page is hidden" do
    all_messages(@ana)
    Presence.connect(@organization.id, @ana.id, "ana-phone", visible: false)

    assert_equal [ @ana_device.endpoint ], deliver { post("<div>Morning all</div>") }.map(&:url)
  end

  test "a plain channel message pushes nothing to its author, a paused member or one gone from the org" do
    all_messages(@ana, @ben)
    @ana.update!(notifications_paused_until: 1.hour.from_now)
    @ben.organization_memberships.find_by(organization: @organization).destroy!

    assert_empty deliver { post("<div>Morning all</div>") }
  end

  test "a bot's plain channel message pushes to the members on All messages" do
    all_messages(@ana, @ben)
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Spar Bot")
    bot.save!
    ChannelMembership.create!(user: bot.user, channel: @channel)
    subscribe_device(bot.user)

    pushes = deliver { post("<div>Build is green</div>", user: bot.user) }

    # Pat is on the default level too; the bot's own device is never used
    assert_equal [ @ana_device, @ben_device, @user.push_subscriptions.sole ].map(&:endpoint).sort, pushes.map(&:url).sort
    assert_equal "Spar Bot: Build is green", push_payload(pushes.first)["body"]
  end

  test "a member on All messages gets one push for a message that also mentions them" do
    all_messages(@ana)

    pushes = deliver { post("<div>#{chip('@Ana Member')} and @channel</div>") }

    assert_equal [ @ana_device.endpoint, @ben_device.endpoint ].sort, pushes.map(&:url).sort
  end

  test "a thread reply doesn't push to members on All messages who aren't in the thread" do
    all_messages(@ana, @ben)
    root = post("<div>Release notes</div>")

    assert_empty deliver { reply(root, "<div>One more thing</div>") }
  end

  test "a member who muted the channel gets no push for @channel, but does for an @name" do
    @ana.channel_memberships.find_by(channel: @channel).update!(notification_level: "muted")

    assert_equal [ @ben_device.endpoint ], deliver { post("<div>@channel lunch</div>") }.map(&:url)
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} lunch</div>") }.map(&:url)
  end

  # Slack's "Nothing": not even an @name or @channel, but still a thread they follow
  test "a member on Nothing gets no push for a plain message or any mention" do
    @ana.channel_memberships.find_by(channel: @channel).update!(notification_level: "nothing")
    all_messages(@ben)

    assert_equal [ @ben_device.endpoint ], deliver { post("<div>Plain</div>") }.map(&:url)
    assert_equal [ @ben_device.endpoint ], deliver { post("<div>@channel lunch</div>") }.map(&:url)
    assert_equal [ @ben_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} lunch</div>") }.map(&:url)
  end

  test "a DM that is muted or set to only mentions pushes nothing" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    membership = @ana.channel_memberships.find_by(channel: dm)

    %w[muted mentions nothing].each do |level|
      membership.update!(notification_level: level)
      assert_empty deliver { post("<div>ping</div>", channel: dm) }, level
    end
  end

  test "a member who paused notifications gets no push until the pause ends" do
    @ana.update!(notifications_paused_until: 1.hour.from_now)

    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    @ana.update!(notifications_paused_until: 1.minute.ago)
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} hi</div>") }.map(&:url)
  end

  test "a member gets no push outside their notification schedule, and does inside it" do
    schedule_notifications(@ana, now_inside: false)
    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    schedule_notifications(@ana, now_inside: true)
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} hi</div>") }.map(&:url)
  end

  test "a mention outside today's custom hours gets no push" do
    schedule_notifications(@ana, now_inside: true)
    inside = @ana.slice(:notification_schedule_start_minute, :notification_schedule_end_minute)
    schedule_notifications(@ana, now_inside: false)
    today = (Time.current.utc.wday - 1) % 7
    outside = [ today, (today - 1) % 7 ].map do |day|
      { day: day, start_minute: @ana.notification_schedule_start_minute, end_minute: @ana.notification_schedule_end_minute }
    end
    # The start and end are inside the window now; today's own hours are not,
    # nor yesterday's, whose overnight window could still be running just
    # after midnight
    @ana.update!(inside.merge(notification_schedule_hours: outside))

    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    @ana.update!(notification_schedule_hours: [])
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} hi</div>") }.map(&:url)
  end

  test "a member with Parletto open gets no push, even with their presence hidden" do
    @ana.update!(presence_visible: false)
    Presence.connect(@organization.id, @ana.id, "ana-tab")

    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    Presence.disconnect(@organization.id, @ana.id, "ana-tab")
    assert_equal [ @ana_device.endpoint ], deliver { post("<div>#{chip('@Ana Member')} hi</div>") }.map(&:url)
  end

  test "the author never gets a push for their own message" do
    pushes = deliver { post("<div>#{chip('@Pat Author')} note to self @channel</div>") }

    assert_not_includes pushes.map(&:url), @user.push_subscriptions.sole.endpoint
  end

  # The root's author replying in their own thread, after others did, plain,
  # also sent to the channel, or sent later (PCORE-852)
  test "the root's author never gets a push for their own reply in their thread" do
    root = post("<div>Plan?</div>")
    reply(root, "<div>Looks good</div>", user: @ana)
    mine = @user.push_subscriptions.sole.endpoint

    pushes = deliver { reply(root, "<div>Thanks</div>") }
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)

    pushes = deliver do
      ThreadReplyService.create(message: Message.new(content: "<div>Also here</div>", also_in_channel: true),
        user: @user, channel: @channel, root_message: root, organization: @organization)
    end
    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)

    ScheduledMessage.create!(user: @user, channel: @channel, thread_root: root, content: "<div>Later</div>",
      send_at: 1.minute.from_now)
    pushes = deliver { travel(2.minutes) { SendScheduledMessagesJob.perform_now } }
    assert_equal "<div>Later</div>", root.replies.last.content.body.to_html.strip
    assert_not_includes pushes.map(&:url), mine
    assert_includes pushes.map(&:url), @ana_device.endpoint
  end

  test "a guest outside the channel gets no push for @channel or their name" do
    guest = create_user("push-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    subscribe_device(guest)

    pushes = deliver { post("<div>#{chip('@Gus Guest')} @channel</div>") }

    assert_equal [ @ana_device, @ben_device ].map(&:endpoint).sort, pushes.map(&:url).sort
  end

  test "someone removed from the organization gets no push" do
    @ana.organization_memberships.find_by(organization: @organization).destroy!

    pushes = deliver { post("<div>@channel lunch</div>") }

    assert_equal [ @ben_device.endpoint ], pushes.map(&:url)
  end

  test "a mentioned bot gets no push" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploy Bot")
    bot.save!
    ChannelMembership.create!(user: bot.user, channel: @channel)
    # Bots can't subscribe; this one is forced, to be sure it's never used
    subscribe_device(bot.user)

    pushes = deliver { post("<div>#{chip('@Deploy Bot')} ship it</div>") }

    assert Mention.exists?(user: bot.user)
    assert_empty pushes
  end

  # "Include a preview of the message in each notification" off (PCORE-976)
  test "a recipient with previews off gets who and where, another the text" do
    all_messages(@ana, @ben)
    @ben.update!(notification_previews: false)

    pushes = deliver { post("<div>The launch code is 0451</div>") }

    by_url = pushes.to_h { |push| [ push.url, push_payload(push) ] }
    assert_equal "Pat Author: The launch code is 0451", by_url.fetch(@ana_device.endpoint)["body"]
    hidden = by_url.fetch(@ben_device.endpoint)
    assert_equal "launch", hidden["title"]
    assert_equal "New message from Pat Author in #launch", hidden["body"]
    assert_equal "channel-#{@channel.id}", hidden["tag"]
    assert_not_includes hidden.values.join, "0451"
  end

  test "previews off: a DM, a mention and a thread reply carry no text" do
    @ana.update!(notification_previews: false)
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)

    dm_push = push_payload(deliver { post("<div>Secret plan</div>", channel: dm) }.sole)
    assert_equal({ "title" => "Pat Author", "body" => "New message from Pat Author" }, dm_push.slice("title", "body"))

    mention = push_payload(deliver { post("<div>#{chip('@Ana Member')} secret plan</div>") }.sole)
    assert_equal "Pat Author mentioned you in launch", mention["title"]
    assert_equal "New message from Pat Author in #launch", mention["body"]

    root = @channel.messages.last
    thread = push_payload(deliver { reply(root, "<div>More of the secret plan</div>") }.sole)
    assert_equal "New reply from Pat Author in #launch", thread["body"]
    assert_equal "thread-#{root.id}", thread["tag"]

    [ dm_push, mention, thread ].each { |payload| assert_no_match(/secret/i, payload.values.join) }
  end

  test "the body is plain text, at most 140 characters" do
    pushes = deliver { post("<div><strong>Bold</strong> &amp; <em>#{'long ' * 60}</em> #{chip('@Ana Member')}</div>") }

    body = push_payload(pushes.sole)["body"]
    assert_operator body.length, :<=, 140
    assert body.start_with?("Bold & long long")
    assert_no_match(/[<>]/, push_payload(pushes.sole).values.join)
  end

  test "an attachment's contents are never sent" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("top secret contents"),
      filename: "notes.txt", content_type: "text/plain")

    pushes = deliver { post(%(<action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>), channel: dm) }

    payload = push_payload(pushes.sole)
    assert_not_includes payload.values.join, "top secret"
    assert payload["body"].present?
  end

  test "a 404 or 410 deletes the subscription; a success records when it was used" do
    gone = subscribe_device(@ana)
    statuses = { gone.endpoint => 410, @ana_device.endpoint => 201 }

    travel_to Time.zone.local(2026, 11, 4, 12) do
      deliver(status: ->(url) { statuses.fetch(url) }) { post("<div>#{chip('@Ana Member')} hi</div>") }
    end

    assert_not PushSubscription.exists?(gone.id)
    assert_equal Time.zone.local(2026, 11, 4, 12), @ana_device.reload.last_used_at
  end

  test "a device whose session is gone or expired gets no push and is unsubscribed" do
    orphan = subscribe_device(@ana, session: nil)
    expired = subscribe_device(@ana, session: @ana.sessions.create!(user_agent: "Lost laptop",
      ip_address: "127.0.0.1", last_seen_at: 31.days.ago))

    pushes = deliver { post("<div>#{chip('@Ana Member')} hi</div>") }

    assert_equal [ @ana_device.endpoint ], pushes.map(&:url)
    assert_not PushSubscription.exists?(orphan.id)
    assert_not PushSubscription.exists?(expired.id)
    assert PushSubscription.exists?(@ana_device.id)
  end

  test "a member whose only device's session expired gets no push" do
    @ana_device.session.update_column(:last_seen_at, 31.days.ago)

    assert_empty deliver { post("<div>#{chip('@Ana Member')} hi</div>") }
    assert_not PushSubscription.exists?(@ana_device.id)
  end

  test "a failing push is logged and the other devices still get theirs" do
    other = subscribe_device(@ana)
    statuses = { @ana_device.endpoint => 500, other.endpoint => 201 }

    pushes = deliver(status: ->(url) { statuses.fetch(url) }) { post("<div>#{chip('@Ana Member')} hi</div>") }

    assert_equal 2, pushes.size
    assert PushSubscription.exists?(@ana_device.id)
    assert_nil @ana_device.reload.last_used_at
    assert other.reload.last_used_at
  end

  test "each message logs one line with the subscriptions delivered to, failed and gone" do
    other = subscribe_device(@ana)
    gone = subscribe_device(@ana)
    statuses = { @ana_device.endpoint => 201, other.endpoint => 500, gone.endpoint => 410 }

    lines = capture_push_summaries do
      deliver(status: ->(url) { statuses.fetch(url) }) { post("<div>#{chip('@Ana Member')} hi</div>") }
    end

    message = @channel.messages.last
    assert_equal [
      "WebPushJob: message #{message.id} native delivered=[] failed=[] gone=[] " \
      "web delivered=[#{@ana_device.id}] failed=[#{other.id}:500] gone=[#{gone.id}] skipped_active=[]"
    ], lines
  end

  test "a message deleted before the job runs logs no line" do
    lines = capture_push_summaries do
      deliver do
        message = post("<div>#{chip('@Ana Member')} oops</div>")
        message.update!(deleted_at: Time.current)
      end
    end

    assert_empty lines
  end

  test "a failure to enqueue never stops the message being created" do
    WebPushJob.stub(:perform_later, ->(*) { raise "queue is down" }) do
      message = post("<div>#{chip('@Ana Member')} hi</div>")
      assert message.persisted?
    end
  end

  test "a message deleted before the job runs pushes nothing" do
    pushes = deliver do
      message = post("<div>#{chip('@Ana Member')} oops</div>")
      message.update!(deleted_at: Time.current)
    end

    assert_empty pushes
  end

  private

  # Runs the block and then the WebPushJobs it enqueued, recording pushes.
  # Those enqueued before it, by the messages a test starts with, are dropped.
  def deliver(status: 201)
    clear_enqueued_jobs
    capture_pushes(status: status) do
      yield
      perform_enqueued_jobs(only: WebPushJob)
    end
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    ChannelMembership.create!(user: user, channel: @channel)
    user
  end

  def all_messages(*users)
    ChannelMembership.where(channel: @channel, user: users).update_all(notification_level: "all")
  end

  def post(content, channel: @channel, user: @user)
    MessageCreationService.create(params: { content: content }, user: user, channel: channel, organization: @organization)
  end

  def reply(root, content, user: @user)
    ThreadReplyService.create(message: Message.new(content: content), user: user, channel: root.channel,
      root_message: root, organization: @organization)
  end

  def chip(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
