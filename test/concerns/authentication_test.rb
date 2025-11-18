require "test_helper"

class AuthenticationTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-auth@example.com", "Test User One")
    @organization = create_organization("Test Organization")
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should require authentication for protected routes" do
    get channels_path
    assert_redirected_to new_session_path
  end

  test "should allow unauthenticated access to login page" do
    get new_session_path
    assert_response :success
  end

  test "should resume session from cookie" do
    session = @user.sessions.create!
    @created_objects << session
    ActionDispatch::TestRequest.create.cookie_jar.tap do |cookie_jar|
      cookie_jar.signed[:session_id] = session.id
      cookies["session_id"] = cookie_jar[:session_id]
    end

    get channels_path
    assert_response :success
  end

  test "should redirect to login with return_to in session" do
    get channels_path
    assert_redirected_to new_session_path
    assert_equal channels_url, session[:return_to_after_authenticating]
  end

  test "should start new session on login" do
    post session_path, params: { session: { email: @user.email, password: "password123" } }

    assert_redirected_to root_path
    assert cookies[:session_id].present?
  end

  test "should terminate session on logout" do
    session = @user.sessions.create!
    @created_objects << session
    ActionDispatch::TestRequest.create.cookie_jar.tap do |cookie_jar|
      cookie_jar.signed[:session_id] = session.id
      cookies["session_id"] = cookie_jar[:session_id]
    end

    delete session_path

    assert_redirected_to new_session_path
    assert_empty cookies[:session_id]
  end

  test "should redirect to onboarding if user has pending invitations" do
    org2 = create_organization("New Org")
    invitation = OrganizationInvitation.create!(
      organization: org2,
      invited_by: @user,
      email: @user.email,
      expires_at: 1.day.from_now
    )
    @created_objects << invitation

    post session_path, params: { session: { email: @user.email, password: "password123" } }

    assert_redirected_to onboarding_organizations_path
    assert cookies[:session_id].present?
  end
end
