require "test_helper"

# The React layout names the signed-in user by id, so the app can open from
# this browser's cache of them before /api/v1/users/current answers
# (PCORE-654). Only the id: no name, email or other profile data.
class LayoutUserIdTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("layout-user-id@example.com", "Layout Person")
  end

  test "a signed-in page carries the user's id and nothing else of theirs" do
    log_in_as @user
    get user_settings_path

    assert_response :success
    assert_select "body[data-logged-in=true][data-user-id=?]", @user.id.to_s
    assert_not_includes response.body, @user.email
    assert_not_includes response.body, @user.name
  end

  test "a page served without a session has no user id" do
    get login_path

    assert_select "body[data-logged-in=false]"
    assert_select "body[data-user-id]", count: 0
  end

  test "after Logout the page has no user id" do
    log_in_as @user
    delete session_path
    get login_path

    assert_select "body[data-user-id]", count: 0
  end
end
