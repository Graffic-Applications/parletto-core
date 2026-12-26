require "test_helper"
require "test_helpers/notification_schedule_test_helper"

# The away email (AwayDigest): who gets one, with what, and how often.
# Messages go through MessageCreationService, as from the API, an hour before
# the job runs; Ana has been away for two.
class AwayDigestJobTest < ActiveSupport::TestCase
  include ActionMailer::TestHelper
  include NotificationScheduleTestHelper

  setup do
    @created_objects = []
    @user = create_user("digest-author@example.com", "Pat Author")
    @organization = create_organization("Digest Org")
    @channel = create_channel("launch")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = member("digest-ana@example.com", "Ana Member")
    @ana.update_column(:last_active_at, 2.hours.ago)
    ActionMailer::Base.deliveries.clear
  end

  test "an unread DM and a mention send one email with both, grouped, linked, and stamp the membership" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    travel_to(1.hour.ago) do
      post("<div>Got a minute?</div>", channel: dm)
      post("<div>#{chip('@Ana Member')} can you review?</div>")
    end

    ran_at = freeze_time { run_job; Time.current }

    email = emails_to(@ana).sole
    assert_equal "New messages in Digest Org: 1 DM, 1 mention", email.subject
    text = email.text_part.body.to_s
    assert_includes text, "Direct message with Pat Author"
    assert_includes text, "- Pat Author: Got a minute?"
    assert_includes text, "#launch"
    assert_includes text, "- Pat Author: @Ana Member can you review?"
    mention = @channel.messages.last
    assert_includes text, "http://example.com/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{mention.id}"
    assert_includes email.html_part.body.to_s, "Got a minute?"
    assert_equal ran_at, membership(@ana).away_digest_sent_at
  end

  test "a plain channel message never sends one" do
    travel_to(1.hour.ago) { post("<div>Ship at 3pm</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "@channel, a user group and a keyword count as mentions" do
    group = UserGroup.create!(organization: @organization, name: "Reviewers", handle: "reviewers")
    group.user_group_memberships.create!(user: @ana)
    @ana.notification_keywords.create!(keyword: "deploy")
    travel_to(1.hour.ago) do
      post("<div>#{chip('@channel')} standup</div>")
      post("<div>#{chip('@reviewers')} please look</div>")
      post("<div>The deploy is done</div>")
    end

    run_job

    assert_equal "New messages in Digest Org: 3 mentions", emails_to(@ana).sole.subject
  end

  test "a mention in a reply only in its thread counts unless they muted the thread" do
    root = post("<div>Plan for Friday</div>", user: @ana)
    ThreadParticipation.find_or_create_by!(user: @ana, root_message_id: root.id)
    @ana.update_column(:last_active_at, 2.hours.ago)
    travel_to(1.hour.ago) { reply(root, "<div>#{chip('@Ana Member')} sounds good</div>") }

    ThreadParticipation.where(user: @ana, root_message_id: root.id).update_all(muted: true)
    run_job
    assert_empty emails_to(@ana)

    ThreadParticipation.where(user: @ana, root_message_id: root.id).update_all(muted: false)
    run_job
    text = emails_to(@ana).sole.text_part.body.to_s
    assert_includes text, "/organizations/#{@organization.id}/channels/#{@channel.id}/threads/#{root.id}?message="
  end

  test "someone active in the last 30 minutes gets none" do
    @ana.update_column(:last_active_at, 10.minutes.ago)
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "a message newer than the away window waits" do
    travel_to(10.minutes.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "a message from before they were last here is not news" do
    @ana.update_column(:last_active_at, 1.hour.ago)
    travel_to(90.minutes.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "a read mention or DM is skipped" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    travel_to(1.hour.ago) do
      post("<div>Got a minute?</div>", channel: dm)
      post("<div>#{chip('@Ana Member')} ping</div>")
    end
    ChannelMembership.where(user: @ana).find_each(&:mark_as_read!)
    @ana.update_column(:last_active_at, 2.hours.ago)

    run_job

    assert_empty emails_to(@ana)
  end

  test "a mention in a channel on Nothing is skipped, as for push" do
    @channel.channel_memberships.where(user: @ana).update_all(notification_level: "nothing")
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} can you review?</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "a DM set to only mentions or muted is skipped, as for push" do
    dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    dm.channel_memberships.where(user: @ana).update_all(notification_level: "mentions")
    travel_to(1.hour.ago) { post("<div>Got a minute?</div>", channel: dm) }

    run_job

    assert_empty emails_to(@ana)
  end

  test "a push delivered since they went away skips them; one from before doesn't" do
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }
    subscription = PushSubscription.create!(user: @ana, endpoint: "https://push.example.com/ana", p256dh: "k", auth: "a",
      last_used_at: 3.hours.ago)
    native = NativePushDevice.create!(user: @ana, platform: "ios", token: "ana-token", last_used_at: 3.hours.ago)

    subscription.update_column(:last_used_at, 1.hour.ago)
    run_job
    assert_empty emails_to(@ana)

    subscription.update_column(:last_used_at, 3.hours.ago)
    native.update_column(:last_used_at, 1.hour.ago)
    run_job
    assert_empty emails_to(@ana)

    native.update_column(:last_used_at, 3.hours.ago)
    run_job
    assert_equal 1, emails_to(@ana).size
  end

  test "at most one email per 24 hours, and the next one only has what came after" do
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} first</div>") }
    run_job
    assert_equal 1, emails_to(@ana).size

    travel 20.minutes
    run_job
    assert_equal 1, emails_to(@ana).size, "not again within 24 hours"

    travel 24.hours
    run_job
    assert_equal 1, emails_to(@ana).size, "nothing new since the last one"

    post("<div>#{chip('@Ana Member')} second</div>")
    travel 1.hour
    run_job
    second = emails_to(@ana).last
    assert_equal 2, emails_to(@ana).size
    assert_equal "New messages in Digest Org: 1 mention", second.subject
    assert_includes second.text_part.body.to_s, "second"
    assert_not_includes second.text_part.body.to_s, "first"
  end

  test "turning the email off in settings skips them" do
    @ana.update!(away_digest_enabled: false)
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "paused notifications get none" do
    @ana.update!(notifications_paused_until: 1.day.from_now)
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job

    assert_empty emails_to(@ana)
  end

  test "outside the notification schedule none is sent; once it opens, it is" do
    schedule_notifications(@ana, now_inside: false)
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    run_job
    assert_empty emails_to(@ana)
    assert_nil membership(@ana).away_digest_sent_at

    schedule_notifications(@ana, now_inside: true)
    run_job
    assert_equal 1, emails_to(@ana).size
  end

  test "nothing is sent without SMTP" do
    travel_to(1.hour.ago) { post("<div>#{chip('@Ana Member')} ping</div>") }

    with_mail_not_configured { run_job }

    assert_empty emails_to(@ana)
    assert_nil membership(@ana).away_digest_sent_at
  end

  test "one email per organization" do
    other = Organization.create!(name: "Second Org")
    @created_objects << other
    OrganizationMembership.create!(user: @user, organization: other, role: "owner")
    OrganizationMembership.create!(user: @ana, organization: other, role: "member")
    other_channel = Channel.create!(name: "ops", organization: other, created_by: @user)
    ChannelMembership.create!(user: @user, channel: other_channel)
    ChannelMembership.create!(user: @ana, channel: other_channel)
    travel_to(1.hour.ago) do
      post("<div>#{chip('@Ana Member')} here</div>")
      MessageCreationService.create(params: { content: "<div>#{chip('@Ana Member')} there</div>" }, user: @user,
        channel: other_channel, organization: other)
    end

    run_job

    assert_equal [ "New messages in Digest Org: 1 mention", "New messages in Second Org: 1 mention" ],
      emails_to(@ana).map(&:subject).sort
  end

  test "lists at most ten messages and says how many more" do
    travel_to(1.hour.ago) { 12.times { |i| post("<div>#{chip('@Ana Member')} number #{i}</div>") } }

    run_job

    text = emails_to(@ana).sole.text_part.body.to_s
    assert_equal 10, text.scan("number").size
    assert_includes text, "number 11"
    assert_not_includes text, "number 1\n"
    assert_includes text, "And 2 more"
  end

  test "candidates are one query per organization, whoever is in it" do
    5.times { |i| member("digest-extra-#{i}@example.com", "Extra Member #{i}") }

    queries = []
    callback = ->(*, payload) { queries << payload[:sql] unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
      AwayDigest.candidates(@organization).load
    end

    # The memberships, then the users and organization preloaded
    assert_operator queries.size, :<=, 3
  end

  private

  def run_job
    AwayDigestJob.perform_now
  end

  def emails_to(user)
    ActionMailer::Base.deliveries.select { |mail| mail.to == [ user.email ] }
  end

  def membership(user)
    OrganizationMembership.find_by!(user: user, organization: @organization)
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    ChannelMembership.create!(user: user, channel: @channel)
    user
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
