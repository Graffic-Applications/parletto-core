require "test_helper"

# Owners read the current organization's analytics through
# /api/v1/organization/analytics, organization from the session: counts only.
class OrganizationAnalyticsApiTest < ActionDispatch::IntegrationTest
  NOW = Time.utc(2026, 12, 17, 12)

  def setup
    travel_to NOW
    @created_objects = []
    @user = create_user("analytics-owner@example.com", "Analytics Owner")
    @member = create_user("analytics-member@example.com", "Analytics Member")
    @reader = create_user("analytics-reader@example.com", "Analytics Reader")
    @quiet = create_user("analytics-quiet@example.com", "Analytics Quiet")
    @organization = create_organization("Analytics Org")
    @general = @organization.channels.find_by!(name: "General")
    @busy = create_channel("analytics-busy")
    [ @member, @reader, @quiet ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
    [ @general, @busy ].each do |channel|
      [ @user, @member, @reader, @quiet ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: channel) }
    end
    ChannelMembership.where(channel: [ @general, @busy ]).update_all(last_read_at: nil)
  end

  def post_message(user, channel, at:, content: "<div>analytics message</div>")
    message = Message.create!(user: user, channel: channel, content: content)
    message.update_columns(created_at: at)
    message
  end

  def analytics
    get api_v1_organization_analytics_path, as: :json
    assert_response :success
    JSON.parse(response.body)
  end

  def day(body, date)
    body["messages_per_day"].find { |d| d["date"] == date }
  end

  test "counts members active by posting or reading, and new members" do
    post_message(@user, @busy, at: 2.hours.ago)
    post_message(@member, @general, at: 5.days.ago)
    ChannelMembership.find_by!(user: @reader, channel: @busy).update_columns(last_read_at: 20.days.ago)
    ChannelMembership.find_by!(user: @quiet, channel: @busy).update_columns(last_read_at: 40.days.ago)
    OrganizationMembership.find_by!(user: @quiet, organization: @organization).update_columns(created_at: 3.days.ago)
    OrganizationMembership.where(organization: @organization).where.not(user: @quiet).update_all(created_at: 60.days.ago)

    log_in_as @user
    # Logging in doesn't read a channel; the owner's post is what counts
    ChannelMembership.where(user: @user).update_all(last_read_at: nil)
    members = analytics["members"]
    assert_equal 4, members["total"]
    assert_equal({ "1" => 1, "7" => 2, "30" => 3 }, members["active"])
    assert_equal({ "7" => 1, "30" => 1 }, members["new"])
  end

  test "messages per UTC day over 30 days, split into public, private and DMs" do
    restricted = Channel.create!(name: "analytics-hidden", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << restricted
    dm = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    @created_objects << dm
    [ @user, @member ].each { |u| ChannelMembership.create!(user: u, channel: dm) }

    2.times { post_message(@user, @busy, at: NOW - 1.hour) }
    post_message(@member, restricted, at: NOW - 1.hour)
    post_message(@member, dm, at: NOW - 1.day)
    post_message(@member, dm, at: NOW - 29.days)
    post_message(@user, @busy, at: NOW - 30.days) # before the first day
    post_message(@user, @busy, at: NOW - 1.hour).update_columns(deleted_at: NOW)
    post_message(@user, @busy, at: NOW - 1.hour).update_columns(kind: Message::SYSTEM_JOIN_KIND)

    log_in_as @user
    body = analytics
    assert_equal 30, body["messages_per_day"].size
    assert_equal "2026-11-18", body["messages_per_day"].first["date"]
    assert_equal({ "date" => "2026-12-17", "public" => 2, "private" => 1, "dms" => 0 }, day(body, "2026-12-17"))
    assert_equal({ "date" => "2026-12-16", "public" => 0, "private" => 0, "dms" => 1 }, day(body, "2026-12-16"))
    assert_equal 1, day(body, "2026-11-18")["dms"]
    assert_equal 0, day(body, "2026-12-01").values_at("public", "private", "dms").sum
  end

  test "top channels: public and the viewer's private ones, never DMs, never another organization's" do
    mine = Channel.create!(name: "analytics-mine", organization: @organization, created_by: @user, kind: :private_channel)
    hidden = Channel.create!(name: "analytics-hidden", organization: @organization, created_by: @member, kind: :private_channel)
    dm = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    @created_objects.push(mine, hidden, dm)
    ChannelMembership.create!(user: @user, channel: mine)
    ChannelMembership.create!(user: @member, channel: hidden)
    ChannelMembership.create!(user: @user, channel: dm)
    other = create_organization("Analytics Other Org")
    other_channel = Channel.create!(name: "analytics-other", organization: other, created_by: @user)
    @created_objects << other_channel

    3.times { post_message(@user, @busy, at: 1.day.ago) }
    2.times { post_message(@user, mine, at: 1.day.ago) }
    5.times { post_message(@member, hidden, at: 1.day.ago) }
    5.times { post_message(@user, dm, at: 1.day.ago) }
    5.times { post_message(@user, other_channel, at: 1.day.ago) }
    post_message(@user, @general, at: 40.days.ago)

    log_in_as @user
    top = analytics["top_channels"]
    assert_equal [ [ "analytics-busy", false, 3 ], [ "analytics-mine", true, 2 ] ],
      top.map { |c| c.values_at("name", "private", "messages") }
    assert_equal @busy.id, top.first["id"]
  end

  test "lists at most #{Organization::Analytics::TOP_CHANNELS} channels" do
    11.times { |i| post_message(@user, create_channel("analytics-extra-#{i}"), at: 1.day.ago) }

    log_in_as @user
    assert_equal Organization::Analytics::TOP_CHANNELS, analytics["top_channels"].size
  end

  test "files shared in live messages and the storage they take, without names" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("a" * 1000), filename: "analytics-plan.txt", content_type: "text/plain")
    old = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("b" * 300), filename: "analytics-old.txt", content_type: "text/plain")
    gone = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("c" * 50), filename: "analytics-gone.txt", content_type: "text/plain")
    embed = ->(b) { %(<div>file</div><action-text-attachment sgid="#{b.attachable_sgid}"></action-text-attachment>) }
    post_message(@user, @busy, at: 1.day.ago, content: embed.(blob))
    post_message(@member, @general, at: 2.days.ago, content: embed.(blob)) # the same file again
    post_message(@user, @busy, at: 60.days.ago, content: embed.(old))
    post_message(@user, @busy, at: 1.day.ago, content: embed.(gone)).update_columns(deleted_at: Time.current)

    log_in_as @user
    get api_v1_organization_analytics_path, as: :json
    body = JSON.parse(response.body)
    assert_equal({ "shared" => 3, "shared_recent" => 2, "bytes" => 1300 }, body["files"])
    assert_not_includes response.body, "analytics-plan"
    assert_not_includes response.body, "analytics message"
  end

  test "a fixed number of aggregate queries however much there is" do
    log_in_as @user
    few = aggregate_queries { analytics }

    6.times { |i| post_message(i.even? ? @user : @member, create_channel("analytics-more-#{i}"), at: (i * 4).days.ago) }
    3.times { |i| OrganizationMembership.create!(user: create_user("analytics-extra-#{i}@example.com", "Extra #{i}"), organization: @organization) }
    assert_equal few, aggregate_queries { analytics }
    assert_equal 6, few
  end

  test "members who aren't owners get a 403" do
    post_message(@user, @busy, at: 1.day.ago)
    log_in_as @member
    get api_v1_organization_analytics_path, as: :json
    assert_response :forbidden
    assert_not_includes response.body, "analytics-busy"
  end

  test "guests get a 403" do
    OrganizationMembership.find_by!(user: @quiet, organization: @organization).update!(role: "guest")
    log_in_as @quiet
    get api_v1_organization_analytics_path, as: :json
    assert_response :forbidden
  end

  test "people outside the organization get no analytics" do
    outsider = create_user("analytics-outsider@example.com", "Analytics Outsider")
    log_in_as outsider
    get api_v1_organization_analytics_path, as: :json
    assert_includes [ 403, 422 ], response.status
    assert_not_includes response.body, "analytics-busy"
  end

  test "bots get a 403, even an owner's" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Analytics bot")
    bot.save!
    @created_objects << bot
    get api_v1_organization_analytics_path, as: :json, headers: { "Authorization" => "Bearer #{bot.token}" }
    assert_response :forbidden
  end

  test "needs a login" do
    get api_v1_organization_analytics_path, as: :json
    assert_response :unauthorized
  end

  test "the settings page is for owners, and the old Insights address leads to it" do
    log_in_as @user
    get organization_organization_settings_analytics_path(@organization)
    assert_response :success
    get "/organizations/#{@organization.id}/settings/insights"
    assert_redirected_to "/organizations/#{@organization.id}/settings/analytics"

    log_in_as @member
    get organization_organization_settings_analytics_path(@organization)
    assert_response :redirect
    assert_not_equal organization_organization_settings_analytics_path(@organization), URI(response.location).path
  end

  private

  # The queries Organization::Analytics runs (annotated), whatever the
  # adapter and the login checks add around them
  def aggregate_queries(&block)
    marker = "/* #{Organization::Analytics::ANNOTATION} */"
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] if payload[:sql].include?(marker) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    queries.size
  end
end
