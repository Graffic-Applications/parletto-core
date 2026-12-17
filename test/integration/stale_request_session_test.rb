require "test_helper"

# A request that started before an organization switch carries the old
# session cookie. When its response lands after the switch's, it must not put
# the old organization back in the session: requests that don't change the
# session send no session cookie (PCORE-698).
class StaleRequestSessionTest < ActionDispatch::IntegrationTest
  KEY = Rails.application.config.session_options[:key]

  def setup
    @created_objects = []
    @user = create_user("stale-session@example.com", "Stale Session")
    @org_a = create_organization("Stale Org A")
    @org_b = create_organization("Stale Org B")
  end

  test "a stale request answered after the switch leaves the session on the new organization" do
    log_in_as @user
    patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json
    before_switch = cookies[KEY]

    # Both go out with the pre-switch cookie; the switch answers first
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json
    assert_response :success
    after_switch = cookies[KEY]
    assert_not_equal before_switch, after_switch

    stale_response = with_session_cookie(before_switch) do
      get "/api/v1/organizations/#{@org_a.id}", as: :json, headers: { "X-Parletto-Organization-Id" => @org_a.id.to_s }
    end
    assert_equal 200, stale_response.status
    assert_nil session_cookie_set_by(stale_response), "a request that didn't change the session must not rewrite it"

    get "/api/v1/organizations", as: :json
    assert_equal @org_b.id, response.parsed_body["current_organization_id"]
  end

  test "read-only API requests send no session cookie" do
    log_in_as @user
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json
    assert session_cookie_set_by(response), "the switch writes the session"

    [ "/api/v1/organizations", "/api/v1/organizations/#{@org_a.id}", "/api/v1/channels" ].each do |path|
      get path, as: :json
      assert_response :success
      assert_nil session_cookie_set_by(response), "#{path} rewrote the session cookie"
    end
  end

  test "requests that change the session still write it" do
    log_in_as @user
    patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json
    patch "/api/v1/organizations/#{@org_b.id}/switch", as: :json
    assert session_cookie_set_by(response)

    # The page of an organization moves the session there
    get organization_organization_root_path(@org_a)
    assert session_cookie_set_by(response)
    get "/api/v1/organizations", as: :json
    assert_equal @org_a.id, response.parsed_body["current_organization_id"]

    # Switching to the organization the session is already on changes nothing
    patch "/api/v1/organizations/#{@org_a.id}/switch", as: :json
    assert_response :success
    assert_nil session_cookie_set_by(response)
  end

  private

  # The browser keeps whatever cookie it was last sent: send the request with
  # an older cookie, then keep the newer one unless the response replaced it
  def with_session_cookie(value)
    current = cookies[KEY]
    cookies[KEY] = value
    yield
    cookies[KEY] = current unless session_cookie_set_by(response)
    response
  end

  def session_cookie_set_by(response)
    Array(response.headers["Set-Cookie"]).flat_map { |c| c.split("\n") }.find { |c| c.start_with?("#{KEY}=") }
  end
end
