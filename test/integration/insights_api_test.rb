require "test_helper"

# PCORE-256: owners read the current organization's insights (last 7 and 30
# days) through /api/v1/insights, organization from the session.
class InsightsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("insights-owner@example.com", "Insights Owner")
    @member = create_user("insights-member@example.com", "Insights Member")
    @quiet = create_user("insights-quiet@example.com", "Insights Quiet")
    @organization = create_organization("Insights Org")
    @general = @organization.channels.find_by!(name: "General")
    @busy = create_channel("insights-busy")
    @dead = create_channel("insights-dead")
    @archived = create_channel("insights-archived")
    [ @member, @quiet ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
    [ @general, @busy, @dead, @archived ].each do |channel|
      [ @user, @member ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: channel) }
    end
  end

  def post_message(user, channel, at:)
    message = Message.create!(user: user, channel: channel, content: "<div>insights message</div>")
    message.update_columns(created_at: at)
    message
  end

  def insights
    get api_v1_insights_path, as: :json
    assert_response :success
    JSON.parse(response.body)
  end

  def window(body, days)
    body["windows"].find { |w| w["days"] == days }
  end

  test "counts members, messages, channels and joins for the last 7 and 30 days" do
    OrganizationMembership.find_by!(user: @quiet, organization: @organization).update_columns(created_at: 3.days.ago)
    OrganizationMembership.find_by!(user: @member, organization: @organization).update_columns(created_at: 20.days.ago)
    OrganizationMembership.find_by!(user: @user, organization: @organization).update_columns(created_at: 100.days.ago)

    3.times { post_message(@user, @busy, at: 2.days.ago) }
    post_message(@member, @busy, at: 10.days.ago)
    post_message(@member, @general, at: 1.day.ago)
    post_message(@user, @general, at: 40.days.ago) # older than both windows
    post_message(@user, @busy, at: 1.day.ago).update_columns(deleted_at: Time.current) # deleted
    post_message(@user, @archived, at: 1.day.ago)
    @archived.update_columns(archived_at: Time.current)
    dm = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    @created_objects << dm
    ChannelMembership.create!(user: @user, channel: dm)
    ChannelMembership.create!(user: @member, channel: dm)
    post_message(@member, dm, at: 15.days.ago)
    # Another organization's activity, where the owner is a member too
    other = create_organization("Insights Other Org")
    other_channel = Channel.create!(name: "insights-other", organization: other, created_by: @user)
    @created_objects << other_channel
    ChannelMembership.find_or_create_by!(user: @user, channel: other_channel)
    5.times { post_message(@user, other_channel, at: 1.day.ago) }

    log_in_as @user
    body = insights
    assert_equal 3, body["member_count"]

    week = window(body, 7)
    assert_equal 5, week["messages"] # 3 busy, 1 general, 1 archived
    assert_equal 2, week["active_members"]
    assert_equal 1, week["new_members"]
    assert_equal [ [ "insights-busy", 3 ], [ "General", 1 ], [ "insights-dead", 0 ] ],
      week["top_channels"].map { |c| [ c["name"], c["messages"] ] }

    month = window(body, 30)
    assert_equal 7, month["messages"] # and 1 in busy, 1 in the DM
    assert_equal 2, month["active_members"]
    assert_equal 2, month["new_members"]
    assert_equal [ [ "insights-busy", 4 ], [ "General", 1 ], [ "insights-dead", 0 ] ],
      month["top_channels"].map { |c| [ c["name"], c["messages"] ] }
    assert_equal @busy.id, month["top_channels"].first["id"]
  end

  test "people who left and bots post messages but aren't active members" do
    post_message(@member, @busy, at: 1.day.ago)
    OrganizationMembership.find_by!(user: @member, organization: @organization).destroy!

    log_in_as @user
    week = window(insights, 7)
    assert_equal 1, week["messages"]
    assert_equal 0, week["active_members"]
  end

  test "private channels are listed and marked private" do
    secret = Channel.create!(name: "insights-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.find_or_create_by!(user: @user, channel: secret)
    post_message(@user, secret, at: 1.day.ago)

    log_in_as @user
    top = window(insights, 7)["top_channels"]
    assert_equal({ "name" => "insights-secret", "private" => true }, top.first.slice("name", "private"))
    assert_equal false, top.find { |c| c["name"] == "General" }["private"]
  end

  test "lists at most #{Api::V1::InsightsController::TOP_CHANNELS} channels" do
    11.times { |i| create_channel("insights-extra-#{i}") }

    log_in_as @user
    assert_equal Api::V1::InsightsController::TOP_CHANNELS, window(insights, 30)["top_channels"].size
  end

  test "the page is a fixed number of queries however much there is" do
    log_in_as @user
    insights
    few = count_queries { insights }

    6.times { |i| post_message(i.even? ? @user : @member, create_channel("insights-more-#{i}"), at: (i * 4).days.ago) }
    3.times { |i| OrganizationMembership.create!(user: create_user("insights-extra-#{i}@example.com", "Extra #{i}"), organization: @organization) }
    assert_equal few, count_queries { insights }
    # The four aggregate queries behind the page
    assert_equal 4, aggregate_queries { insights }
  end

  test "members who aren't owners get a 403" do
    log_in_as @member
    get api_v1_insights_path, as: :json
    assert_response :forbidden
  end

  test "people outside the organization get a 403" do
    outsider = create_user("insights-outsider@example.com", "Insights Outsider")
    log_in_as outsider
    get api_v1_insights_path, as: :json
    assert_includes [ 403, 422 ], response.status
    assert_not_includes response.body, "insights-busy"
  end

  test "needs a login" do
    get api_v1_insights_path, as: :json
    assert_response :unauthorized
  end

  test "the settings page is for owners" do
    log_in_as @user
    get organization_organization_settings_insights_path(@organization)
    assert_response :success

    log_in_as @member
    get organization_organization_settings_insights_path(@organization)
    assert_response :redirect
  end

  private

  # Every query, cached ones too, so the count holds on PostgreSQL (PCORE-242)
  def count_queries(&block)
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    queries.size
  end

  # The queries the controller runs itself (annotated), whatever the adapter
  # and the login checks add around them
  def aggregate_queries(&block)
    marker = "/* #{Api::V1::InsightsController::ANNOTATION} */"
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] if payload[:sql].include?(marker) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    queries.size
  end
end
