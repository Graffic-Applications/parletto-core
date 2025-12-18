module SessionTestHelper
  # In parallel test runs, a previous test's cookies/session can leak into the next
  # test within the same process, causing authentication/organization redirects.
  # Hard reset all per-request globals and cookies to keep tests deterministic.
  def reset_auth_state!
    Current.reset

    # Clear signed session cookie used by our auth layer
    cookies.delete(:session_id)
    cookies.delete("session_id")

    # Clear any Rails session cookie (stores current_organization_id, etc.)
    cookies.clear if cookies.respond_to?(:clear)
  end

  def sign_in_as(user)
    Current.session = user.sessions.create!

    ActionDispatch::TestRequest.create.cookie_jar.tap do |cookie_jar|
      cookie_jar.signed[:session_id] = Current.session.id
      cookies["session_id"] = cookie_jar[:session_id]
    end
  end

  def sign_out
    Current.session&.destroy!
    cookies.delete("session_id")
  end
end

# Include the helper and set up the reset callback.
# We must do this DIRECTLY on the class (not via on_load) because with eager_load=true
# in CI, ActionDispatch::IntegrationTest is already loaded before this file runs,
# and on_load hooks only fire when the class is first loaded.
ActionDispatch::IntegrationTest.include SessionTestHelper
ActionDispatch::IntegrationTest.setup :reset_auth_state!
