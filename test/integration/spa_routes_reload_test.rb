require "test_helper"

# Every organization page React Router knows must also be a Rails route, or
# a reload there (pull to refresh on a phone, the app coming back) gets a
# 404. /organizations/:id/activity had none (PCORE-786).
class SpaRoutesReloadTest < ActionDispatch::IntegrationTest
  ROUTE_FILES = %w[OrganizationRoutes OrganizationSettingsRoutes UserSettingsRoutes].map do |name|
    Rails.root.join("app/javascript/react/routes/#{name}.tsx")
  end

  def setup
    @created_objects = []
    @user = create_user("spa-routes-user@example.com", "Rhea Reload")
    @organization = create_organization("SPA Routes Org")
    @channel = create_channel("spa-routes-room")
    @user.ensure_membership_in(@channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    log_in_as @user
  end

  # Server health 404s on purpose for anyone but a server admin
  NOT_FOR_EVERY_OWNER = [ "/organizations/:organizationId/settings/health" ].freeze

  def client_paths
    ROUTE_FILES.flat_map { |file| File.read(file).scan(/path: "([^"]+)"/).flatten }.uniq - NOT_FOR_EVERY_OWNER
  end

  test "a reload on any organization or settings page renders the app" do
    paths = client_paths
    assert_includes paths, "/organizations/:organizationId/activity"

    paths.each do |pattern|
      path = pattern
        .gsub(":organizationId", @organization.id.to_s)
        .gsub(":rootId", @root.id.to_s)
        .gsub(":id", @channel.id.to_s)
      get path, headers: { "Accept" => "text/html" }
      assert_includes [ 200, 302 ], response.status, "#{path} answered #{response.status}"
    end
  end
end
