module Api
  module V1
    # parletto:doctor's checks for Settings → Server health, server admins
    # only (ServerAdmin): anyone else gets a 404, so a host with several
    # organizations doesn't show its configuration to their owners. Runs
    # Parletto::Doctor as the rake task does, with the latest release from
    # GitHub kept in Rails.cache for an hour; ?refresh=1 asks again.
    class ServerHealthController < BaseController
      # Where to read how to fix a WARN or FAIL, by check name: the section
      # the check's message points at
      DOCS = "https://github.com/Graffic-Applications/parletto-core/blob/main/".freeze
      DOCS_URLS = {
        "Version" => "UPGRADING.md#upgrade-step-by-step",
        "Credentials" => "README.md#2-create-production-credentials",
        "Secret key" => "README.md#back-up-and-restore",
        "Host" => "README.md#environment-variables",
        "Mail" => "DEPLOYMENT.md#email-smtp",
        "HTTPS" => "DEPLOYMENT.md#tls",
        "Push" => "docs/self-hosting.md#notifications-when-parletto-is-closed",
        "Last backup" => "README.md#back-up-and-restore",
        "Migrations" => "UPGRADING.md#upgrade-step-by-step",
        "Integrity" => "README.md#back-up-and-restore",
        "Jobs" => "DEPLOYMENT.md#background-jobs-required"
      }.transform_values { |path| DOCS + path }.freeze
      BUCKET_DOCS_URL = "#{DOCS}DEPLOYMENT.md#file-uploads-local-disk-or-cloudflare-r2".freeze

      before_action :require_login
      before_action :require_server_admin

      def show
        Rails.cache.delete(Parletto::Doctor::LATEST_RELEASE_CACHE_KEY) if params[:refresh].present?
        doctor = Parletto::Doctor.new(cache: Rails.cache)

        render json: {
          version: Parletto.version,
          revision: Parletto.revision,
          checked_at: Time.current.iso8601,
          checks: doctor.results.map do |check|
            {
              status: check.status.to_s,
              name: check.name,
              message: check.message,
              docs_url: docs_url(check.name)
            }
          end
        }
      end

      private

      def require_server_admin
        return if ServerAdmin.allowed?(current_user, current_organization)

        render json: { success: false, errors: [ "Not found" ] }, status: :not_found
      end

      def docs_url(name)
        name.start_with?("Bucket ") ? BUCKET_DOCS_URL : DOCS_URLS[name]
      end
    end
  end
end
