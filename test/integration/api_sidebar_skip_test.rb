require "test_helper"

# The HTML pages load the sidebar's channels, DMs and organizations; no
# /api/v1 response uses them, and loading them read every member of every
# channel the user is in on each request (PCORE-448).
class ApiSidebarSkipTest < ActionDispatch::IntegrationTest
  # The sidebar's preload of channel members: no API action reads members
  # by a list of channel ids for a sidebar-sized request
  SIDEBAR_MEMBERS_SQL = /FROM "channel_memberships" WHERE "channel_memberships"."channel_id" IN \(/

  def setup
    @created_objects = []
    @user = create_user("sidebar-skip-me@example.com", "Skip Me")
    @other = create_user("sidebar-skip-other@example.com", "Skip Other")
    @organization = create_organization("Sidebar Skip Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    channel = create_channel("sidebar-skip")
    [ @user, @other ].each { |person| ChannelMembership.create!(user: person, channel: channel) }
    Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    log_in_as @user
  end

  def statements(&block)
    sql = []
    counter = ->(*, payload) { sql << payload[:sql] unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    sql
  end

  test "an API request doesn't load the sidebar" do
    sql = statements { get "/api/v1/users/current", as: :json }

    assert_response :success
    assert_empty sql.grep(SIDEBAR_MEMBERS_SQL)
    %i[@channels @recent_direct_messages @channel_unread_counts @user_organizations].each do |name|
      assert_not controller.instance_variable_defined?(name), "#{name} was loaded"
    end
  end

  test "an HTML page still loads it" do
    sql = statements { get root_path }

    assert_response :success
    assert_not_empty sql.grep(SIDEBAR_MEMBERS_SQL)
    assert_equal [ "General", "sidebar-skip" ], controller.instance_variable_get(:@channels).map(&:name)
    assert_equal 1, controller.instance_variable_get(:@recent_direct_messages).size
    assert_equal [ @organization ], controller.instance_variable_get(:@user_organizations).to_a
  end
end
