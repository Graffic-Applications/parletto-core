# The files that let the iOS and Android apps open this server's links
# (PCORE-598): Android App Links (/.well-known/assetlinks.json) and iOS
# Universal Links (/.well-known/apple-app-site-association). Phones fetch them
# from the link's host to check that the app may open its links. Without the
# ENV values below they are 404s, and links open in the browser.
#
# - APP_LINKS_ANDROID_PACKAGE: the app's application ID (com.parletto.app)
# - APP_LINKS_ANDROID_CERT_SHA256: the SHA-256 fingerprints of the certificates
#   the installed app is signed with, comma-separated (with Play App Signing:
#   Play's app signing key, plus the upload key for builds installed directly)
# - APP_LINKS_IOS_APP_IDS: <team ID>.<bundle ID>, comma-separated
#
# Which links open the app is PATHS here and the intent filter in
# mobile/android/app/src/main/AndroidManifest.xml; keep the two the same.
# See docs/mobile.md#links-that-open-the-app.
class AppLinksController < ActionController::Base
  # The organization's pages (PCORE-718): a channel, a thread or a message
  # link (?message= on either), and the other pages of the React app. Listed
  # one by one rather than /organizations/*, since an Android intent filter
  # can't leave out the downloads under it (files/download, settings/export).
  ORGANIZATION_PAGES = %w[
    channels/* dms/new home threads mentions saved drafts unreads catch-up people files
    settings settings/details settings/members settings/groups settings/integrations
    settings/emoji settings/channels settings/reports settings/audit-log settings/analytics
    settings/health settings/membership
  ].freeze

  # The invitation email's link, the links of emails sent before it
  # (sign in, or sign up with the invitation), shareable invite links and
  # the organization's pages. "*" is any characters (Android's ".*").
  PATHS = [
    "/invitations/*", "/login", "/signup", "/join/*",
    *ORGANIZATION_PAGES.map { |page| "/organizations/*/#{page}" }
  ].freeze

  def assetlinks
    package = ENV["APP_LINKS_ANDROID_PACKAGE"].to_s.strip
    fingerprints = list(ENV["APP_LINKS_ANDROID_CERT_SHA256"]).map(&:upcase)
    return head :not_found if package.empty? || fingerprints.empty?

    render json: [ {
      relation: [ "delegate_permission/common.handle_all_urls" ],
      target: { namespace: "android_app", package_name: package, sha256_cert_fingerprints: fingerprints }
    } ]
  end

  def apple_app_site_association
    app_ids = list(ENV["APP_LINKS_IOS_APP_IDS"])
    return head :not_found if app_ids.empty?

    render json: {
      applinks: {
        details: [ { appIDs: app_ids, components: PATHS.map { |path| { "/" => path } } } ]
      }
    }
  end

  private
    def list(value)
      value.to_s.split(",").map(&:strip).reject(&:empty?)
    end
end
