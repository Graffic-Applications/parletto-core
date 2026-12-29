require "test_helper"
require "minitest/mock"

# The first reply gives every channel member a ThreadParticipation
# for the "View thread" link and badge. On later replies only the thread's
# followers, the people who wrote or are mentioned in it, get "thread_reply",
# the browser notification; everyone else keeps the count-only
# "own_thread_reply".
class ThreadReplyAudienceTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("audience-sender@example.com", "Audience Sender")
    @root_author = create_user("audience-root@example.com", "Audience Root")
    @replier = create_user("audience-replier@example.com", "Audience Replier")
    @muted = create_user("audience-muted@example.com", "Audience Muted")
    @lurker = create_user("audience-lurker@example.com", "Audience Lurker")
    @mentioned = create_user("audience-mentioned@example.com", "Audience Mentioned")
    @organization = create_organization("Audience Org")
    @channel = create_channel("audience-room")
    [ @user, @root_author, @replier, @muted, @lurker, @mentioned ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member") unless user == @user
      ChannelMembership.create!(user: user, channel: @channel)
    end

    @root = MessageCreationService.create(params: { content: "<div>Root</div>" }, user: @root_author,
      channel: @channel, organization: @organization)
    @first_reply = earlier_reply(@replier, "First")
    earlier_reply(@muted, "Then muted")
    ThreadParticipation.find_by!(user: @muted, root_message: @root).update!(muted: true)

    log_in_as @user
  end

  def earlier_reply(user, text)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: user,
      channel: @channel, root_message: @root, organization: @organization).message
  end

  # [user_id, type] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload[:type] ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def recipients(deliveries, type)
    deliveries.select { |_, t| t == type }.map(&:first).sort
  end

  def reply(content)
    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/replies",
        params: { message: { content: content } }, as: :json
    end
    assert_response :success
    deliveries
  end

  test "every member got a participation from the first reply" do
    assert ThreadParticipation.exists?(user: @lurker, root_message: @root)
  end

  test "a later reply notifies the root author and earlier repliers, not members who never wrote" do
    deliveries = reply("<div>Second</div>")

    assert_equal [ @root_author.id, @replier.id ].sort, recipients(deliveries, "thread_reply")
    assert_includes recipients(deliveries, "own_thread_reply"), @lurker.id
    assert_includes recipients(deliveries, "own_thread_reply"), @mentioned.id
    assert_includes recipients(deliveries, "own_thread_reply"), @user.id
  end

  # As in Slack, "M new" on the parent is for threads they follow (PCORE-481);
  # the participation still counts for the bell
  test "a member who never wrote gets no thread_unread_counts, though the participation counts" do
    deliveries = reply("<div>Second</div>")

    assert_not_includes recipients(deliveries, "thread_unread_counts"), @lurker.id
    assert_equal 1, recipients(deliveries, "own_thread_reply").count(@lurker.id)
    assert_operator ThreadParticipation.find_by!(user: @lurker, root_message: @root).unread_count, :>, 0
  end

  test "thread_unread_counts goes to those who wrote in the thread or are mentioned in it" do
    deliveries = reply("<div>Second <span>@#{@mentioned.name}</span></div>")

    assert_equal [ @replier.id, @root_author.id, @mentioned.id ].sort, recipients(deliveries, "thread_unread_counts").sort

    deliveries = reply("<div>Third</div>")
    assert_equal [ @replier.id, @root_author.id, @mentioned.id ].sort, recipients(deliveries, "thread_unread_counts").sort,
      "a member mentioned once follows the thread"
  end

  # The first reply to a root that mentions a member: they follow the thread
  test "a member the root mentions gets thread_unread_counts" do
    root = MessageCreationService.create(params: { content: "<div>Hey <span>@#{@lurker.name}</span></div>" },
      user: @root_author, channel: @channel, organization: @organization)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
        params: { message: { content: "<div>First</div>" } }, as: :json
    end

    assert_response :success
    assert_equal [ @root_author.id, @lurker.id ].sort, recipients(deliveries, "thread_unread_counts").sort
    assert_equal 1, ThreadParticipation.find_by!(user: @lurker, root_message: root).unread_count
    assert_equal 1, recipients(deliveries, "thread_reply").count(@lurker.id), "following it, they are notified"
  end

  # Following a thread means getting its reply notifications, as in Slack
  # (PCORE-487)
  test "a member the root mentions is notified of its later replies" do
    root = MessageCreationService.create(params: { content: "<div>Hey <span>@#{@lurker.name}</span></div>" },
      user: @root_author, channel: @channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>First</div>"), user: @replier,
      channel: @channel, root_message: root, organization: @organization)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
        params: { message: { content: "<div>Second</div>" } }, as: :json
    end

    assert_response :success
    assert_equal [ @root_author.id, @replier.id, @lurker.id ].sort, recipients(deliveries, "thread_reply")
    assert_not_includes recipients(deliveries, "own_thread_reply"), @lurker.id
  end

  test "a member a reply mentions is notified of the replies after it, not of those before" do
    reply("<div>Second <span>@#{@mentioned.name}</span></div>")

    deliveries = reply("<div>Third</div>")

    assert_equal 1, recipients(deliveries, "thread_reply").count(@mentioned.id)
    assert_not_includes ThreadParticipants.ids(@first_reply), @mentioned.id
  end

  test "a member mentioned by @channel in a reply follows the thread and is notified of the next" do
    reply("<div>Second @channel</div>")

    deliveries = reply("<div>Third</div>")

    assert_equal 1, recipients(deliveries, "thread_reply").count(@lurker.id)
  end

  test "a follower who muted the thread gets only the count update" do
    reply("<div>Second <span>@#{@mentioned.name}</span></div>")
    ThreadParticipation.find_by!(user: @mentioned, root_message: @root).update!(muted: true)

    deliveries = reply("<div>Third</div>")

    assert_not_includes recipients(deliveries, "thread_reply"), @mentioned.id
    assert_equal 1, recipients(deliveries, "own_thread_reply").count(@mentioned.id)
  end

  # Apps aren't anyone: the webhook's creator follows the thread by its
  # message but isn't notified for it
  test "the person behind an app's root is not notified of its replies" do
    root = @channel.messages.create!(user: @lurker, app_name: "CI", content: "<div>Build failed</div>")
    ThreadReplyService.create(message: Message.new(content: "<div>Looking</div>"), user: @replier,
      channel: @channel, root_message: root, organization: @organization)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
        params: { message: { content: "<div>Fixed</div>" } }, as: :json
    end

    assert_response :success
    assert_equal [ @replier.id ], recipients(deliveries, "thread_reply")
    assert_includes recipients(deliveries, "own_thread_reply"), @lurker.id
    assert_includes recipients(deliveries, "thread_unread_counts"), @lurker.id, "they still follow it"
  end

  test "a mentioning reply since deleted no longer makes its member a follower" do
    reply("<div>Second <span>@#{@mentioned.name}</span></div>")
    Message.where(thread_root: @root).order(:id).last.update!(deleted_at: Time.current)

    deliveries = reply("<div>Third</div>")

    assert_not_includes recipients(deliveries, "thread_reply"), @mentioned.id
    assert_includes recipients(deliveries, "own_thread_reply"), @mentioned.id
  end

  # Made before the participants are notified, so a first mention reaches
  # them as a participant's does: thread_reply, its unread count and the
  # channel badge
  test "a member mentioned in a thread's first reply gets an unmuted participation counting it" do
    root = MessageCreationService.create(params: { content: "<div>New root</div>" }, user: @root_author,
      channel: @channel, organization: @organization)
    ChannelMembership.find_by!(user: @lurker, channel: @channel).update!(unread_count: 0)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
        params: { message: { content: "<div>First <span>@#{@lurker.name}</span></div>" } }, as: :json
    end

    assert_response :success
    participation = ThreadParticipation.find_by!(user: @lurker, root_message: root)
    assert_equal [ 1, false ], [ participation.unread_count, participation.muted ]
    assert_equal 1, recipients(deliveries, "thread_reply").count(@lurker.id)
    assert_equal 1, recipients(deliveries, "thread_unread_counts").count(@lurker.id)
    assert_includes recipients(deliveries, "unread_counts"), @lurker.id
    assert_equal 1, ChannelMembership.find_by!(user: @lurker, channel: @channel).unread_count
  end

  # MentionParserService adds no one @channel mentions to the thread
  test "a member a thread's first reply mentions with @channel gets the same" do
    root = MessageCreationService.create(params: { content: "<div>New root</div>" }, user: @root_author,
      channel: @channel, organization: @organization)
    ChannelMembership.find_by!(user: @lurker, channel: @channel).update!(unread_count: 0)

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
        params: { message: { content: "<div>First @channel</div>" } }, as: :json
    end

    assert_response :success
    assert Mention.exists?(user: @lurker, message: Message.where(thread_root: root))
    participation = ThreadParticipation.find_by!(user: @lurker, root_message: root)
    assert_equal [ 1, false ], [ participation.unread_count, participation.muted ]
    assert_equal 1, recipients(deliveries, "thread_unread_counts").count(@lurker.id)
    assert_includes recipients(deliveries, "unread_counts"), @lurker.id
    assert_equal 1, ChannelMembership.find_by!(user: @lurker, channel: @channel).unread_count
  end

  test "a participant who muted the thread gets no thread_reply" do
    deliveries = reply("<div>Second</div>")

    assert_not_includes recipients(deliveries, "thread_reply"), @muted.id
    assert_not_includes recipients(deliveries, "thread_unread_counts"), @muted.id
  end

  # So a thread panel they have open still shows the reply
  test "a participant who muted the thread still gets one count-only own_thread_reply" do
    deliveries = reply("<div>Second</div>")

    assert_equal 1, recipients(deliveries, "own_thread_reply").count(@muted.id)
  end

  test "a mentioned member who never wrote gets one thread_reply" do
    deliveries = reply("<div>Second <span>@#{@mentioned.name}</span></div>")

    assert_equal 1, recipients(deliveries, "thread_reply").count(@mentioned.id)
    assert_not_includes recipients(deliveries, "own_thread_reply"), @mentioned.id
    assert_not_includes recipients(deliveries, "thread_reply"), @lurker.id
  end

  test "a mention gets through the thread's mute" do
    deliveries = reply("<div>Second <span>@#{@muted.name}</span></div>")

    assert_equal 1, recipients(deliveries, "thread_reply").count(@muted.id)
  end

  test "an earlier reply since deleted doesn't make its author a participant" do
    @first_reply.update!(deleted_at: Time.current)

    deliveries = reply("<div>Second</div>")

    assert_equal [ @root_author.id ], recipients(deliveries, "thread_reply")
    assert_includes recipients(deliveries, "own_thread_reply"), @replier.id
  end

  # The root's author replying in their own thread gets only the count-only
  # own_thread_reply, on every device, whether the reply goes out in the
  # request or from MessageFanoutJob, and also sent to the channel only the
  # timeline's channel_reply, which notifies nobody (PCORE-852)
  test "the root's author replying in their own thread gets no thread_reply or unread count" do
    participation = ThreadParticipation.find_by!(user: @root_author, root_message: @root)
    unread = participation.unread_count
    own_reply = lambda do |text, also: false|
      record_deliveries do
        ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>", also_in_channel: also),
          user: @root_author, channel: @channel, root_message: @root, organization: @organization)
        perform_enqueued_jobs(only: MessageFanoutJob)
      end.select { |user_id, _| user_id == @root_author.id }.map(&:last)
    end

    assert_equal [ "own_thread_reply" ], own_reply.call("Plain")
    assert_equal [ "own_thread_reply", "channel_reply" ], own_reply.call("Also in channel", also: true)
    assert_equal [ "own_thread_reply" ], own_reply.call("@channel note to self")
    MessageNotificationService.stub(:fan_out_later?, true) do
      assert_equal [ "own_thread_reply" ], own_reply.call("Fanned out")
    end
    assert_equal unread, participation.reload.unread_count, "their own replies add nothing to their count"
  end

  test "a member who unmuted a thread they never wrote in is still not a participant" do
    ThreadParticipation.find_by!(user: @lurker, root_message: @root).update!(muted: true)
    log_in_as @lurker
    patch "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/thread/mute", as: :json
    assert_response :success
    assert_not ThreadParticipation.find_by!(user: @lurker, root_message: @root).muted
    log_in_as @user

    deliveries = reply("<div>Second</div>")

    assert_not_includes recipients(deliveries, "thread_reply"), @lurker.id
  end

  test "the in-app thread_reply audience is the Web Push one" do
    deliveries = reply("<div>Second</div>")
    second = Message.where(thread_root: @root).order(:id).last

    assert_equal (ThreadParticipants.ids(second) - [ @user.id ]).sort, recipients(deliveries, "thread_reply")
  end
end
