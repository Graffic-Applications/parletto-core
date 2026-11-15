require "test_helper"

# The sidebar's channels, DMs and organizations used to load on every
# signed-in request. /api/v1 skipped it first (PCORE-448); no view read
# them either, and the React app gets the sidebar from the API, so the
# loaders are gone (PCORE-449).
class ApiSidebarSkipTest < ActionDispatch::IntegrationTest
  # The sidebar's preload of channel members: no action reads members by a
  # list of channel ids for a sidebar-sized request
  SIDEBAR_MEMBERS_SQL = /FROM "channel_memberships" WHERE "channel_memberships"."channel_id" IN \(/
  SIDEBAR_IVARS = %i[@channels @recent_direct_messages @channel_unread_counts @user_organizations].freeze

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

  def assert_sidebar_not_loaded(sql)
    assert_empty sql.grep(SIDEBAR_MEMBERS_SQL)
    SIDEBAR_IVARS.each do |name|
      assert_not controller.instance_variable_defined?(name), "#{name} was loaded"
    end
  end

  test "an API request doesn't load the sidebar" do
    sql = statements { get "/api/v1/users/current", as: :json }

    assert_response :success
    assert_sidebar_not_loaded sql
  end

  test "no HTML page loads it" do
    [ root_path, user_settings_path ].each do |path|
      sql = statements { get path }

      assert_response :success
      assert_sidebar_not_loaded sql
    end
  end
end
