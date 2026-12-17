# The cookie session store, except that a request which didn't change the
# session sends no session cookie back. Rails' store rewrites the cookie on
# every request that read the session, with whatever that request started
# with. So a request sent before an organization switch, answered after it,
# put the old organization back in the session (PCORE-698). Only requests that
# change the session write it now, and they write what they changed.
#
# There is no expire_after, so the cookie has no expiry to slide forward. A
# reset_session, flash, CSRF token or any other change is a different session
# and is written as before.
class UnchangedSessionCookieStore < ActionDispatch::Session::CookieStore
  LOADED_KEY = "parletto.session.loaded".freeze

  def load_session(req)
    session_id, data = super
    req.set_header(LOADED_KEY, data.deep_dup)
    [ session_id, data ]
  end

  private
    def commit_session?(req, session, options)
      return false unless super
      return true if force_options?(options) || !req.has_header?(LOADED_KEY)

      # commit_session drops nil values before writing
      session.to_hash.compact != req.get_header(LOADED_KEY).compact
    end
end
