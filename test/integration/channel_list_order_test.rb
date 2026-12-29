require "test_helper"

# GET /api/v1/channels lists the sidebar's channels A-Z ignoring case, as
# in Slack, so SQLite (which sorts bytewise, uppercase first) and
# PostgreSQL (whose collation ignores case) give the same order (PCORE-856).
class ChannelListOrderTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("list-order@example.com", "List Order")
    @organization = create_organization("List Order Org")
    %w[Gamma alpha beta Delta].each do |name|
      ChannelMembership.create!(user: @user, channel: create_channel(name))
    end
    log_in_as @user
  end

  test "channels sort A-Z regardless of capitalization" do
    get "/api/v1/channels", as: :json

    assert_response :success
    names = response.parsed_body["channels"].pluck("name")
    assert_equal %w[alpha beta Delta Gamma General], names
  end
end
