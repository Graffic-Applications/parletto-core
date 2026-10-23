require "test_helper"

# PCORE-122: emptying the About Me description and saving must clear it.
class UserDescriptionClearTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("description-clear@example.com", "Desc Clear")
    @user.update!(description: "I write the docs")
    log_in_as @user
  end

  test "PATCH /user/settings with an empty description clears it" do
    patch "/user/settings", params: { user: { description: "" } }, as: :json

    assert_response :success
    assert_predicate @user.reload.description, :blank?
    assert_equal "Desc Clear", @user.name
  end

  # The About Me form saves through this endpoint.
  test "PATCH /api/v1/users/current with an empty description clears it" do
    patch "/api/v1/users/current", params: { name: "Desc Clear", email: @user.email, description: "" }, as: :json

    assert_response :success
    assert_predicate @user.reload.description, :blank?
    get "/api/v1/users/current", as: :json
    assert_predicate response.parsed_body.dig("user", "description"), :blank?
  end
end
