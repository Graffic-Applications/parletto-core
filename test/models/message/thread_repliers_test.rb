require "test_helper"

# The faces before a root's "N replies", as in Slack (PCORE-925): who wrote
# its live replies, whoever replied last first, at most three, loaded for a
# page of roots at once.
class Message::ThreadRepliersTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("repliers-owner@example.com", "Root Author")
    @organization = create_organization("Repliers Org")
    @channel = create_channel("repliers")
    @people = Array.new(4) { |i| create_user("repliers-#{i}@example.com", "Replier #{i}") }
    ([ @user ] + @people).each { |user| ChannelMembership.create!(user: user, channel: @channel) }
  end

  def root
    Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
  end

  def reply(root, user, **attrs)
    Message.create!(user: user, channel: @channel, thread_root: root, content: "<div>Reply</div>", **attrs)
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  test "distinct repliers of live replies, whoever replied last first, at most three" do
    thread = root
    a, b, c, d = @people
    reply(thread, a)
    reply(thread, b)
    reply(thread, a)
    reply(thread, c)
    reply(thread, d).update_column(:deleted_at, Time.current)
    # An app's reply has no face
    reply(thread, d, app_name: "Deploys")

    repliers = Message.thread_repliers([ thread.reload ])[thread.id]
    assert_equal [ c.id, a.id, b.id ], repliers.map { |r| r[:id] }
    assert_equal({ id: c.id, name: "Replier 2", photo_url: nil, bot: false }, repliers.first)

    reply(thread, d)
    assert_equal [ d.id, c.id, a.id ], Message.thread_repliers([ thread.reload ])[thread.id].map { |r| r[:id] }
  end

  test "roots without live replies, and replies, have none" do
    quiet = root
    gone = root
    reply(gone, @people.first).update_column(:deleted_at, Time.current)
    answer = reply(root, @people.first)

    repliers = Message.thread_repliers([ quiet.reload, gone.reload, answer ])
    assert_nil repliers[quiet.id]
    assert_nil repliers[gone.id]
    assert_nil repliers[answer.id]
    assert_equal({}, Message.thread_repliers([ quiet ]))
  end

  test "a bot replier is marked, and photos come with the users" do
    bot = @people.last
    bot.update_column(:bot, true)
    @people.first.photo.attach(io: StringIO.new("png"), filename: "me.png", content_type: "image/png")
    thread = root
    reply(thread, bot)
    reply(thread, @people.first)

    first, second = Message.thread_repliers([ thread.reload ])[thread.id]
    assert first[:photo_url].present?
    assert_equal [ false, true ], [ first[:bot], second[:bot] ]
  end

  test "the same queries for 1 root as for 20" do
    make = -> {
      thread = root
      @people.each { |person| reply(thread, person) }
      @people.first.photo.attach(io: StringIO.new("png"), filename: "me.png", content_type: "image/png") unless @people.first.photo.attached?
      thread.reload
    }
    one = [ make.call ]
    few = count_queries { Message.thread_repliers(one) }

    many = Array.new(20) { make.call }
    assert_equal few, count_queries { assert_equal 20, Message.thread_repliers(many).size }
  end

  test "the presenter adds repliers only when given them" do
    thread = root
    reply(thread, @people.first)
    options = { thread_repliers: Message.thread_repliers([ thread.reload ]) }

    json = MessagePresenter.present(thread, organization: @organization, viewer: @user, **options)
    assert_equal [ @people.first.id ], json[:repliers].map { |r| r[:id] }
    assert_not MessagePresenter.present(thread, organization: @organization, viewer: @user).key?(:repliers)
  end
end
