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
  # The invitation email's link, the links of emails sent before it
  # (sign in, or sign up with the invitation) and shareable invite links
  PATHS = [ "/invitations/*", "/login", "/signup", "/join/*" ].freeze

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
