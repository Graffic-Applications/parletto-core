# ActionDispatch::Static sends config.public_file_server.headers for every file
# in public/. The far-future cache-control there is only safe for digest-stamped
# files (Propshaft's /assets, Vite's /vite). Everything else (robots.txt, icons,
# site.webmanifest, error pages) keeps its URL across deploys, so a CDN or browser
# holding it for a year would never see a change. This middleware sits outside
# ActionDispatch::Static and swaps the long header for a short one on those files.
#
# The service worker (PCORE-285) gets no-cache instead: a browser checks it
# for updates on its own schedule, and a cached copy would keep an old worker
# running after a deploy.
class PublicFileCacheControl
  SHORT_CACHE_CONTROL = "public, max-age=300".freeze
  NO_CACHE = "no-cache".freeze
  NO_CACHE_PATHS = %w[ /service-worker.js ].freeze

  def initialize(app)
    @app = app
  end

  def call(env)
    status, headers, body = @app.call(env)

    if static_file_header?(headers) && NO_CACHE_PATHS.include?(env["PATH_INFO"])
      headers["cache-control"] = NO_CACHE
    elsif static_file_header?(headers) && !fingerprinted?(env["PATH_INFO"])
      headers["cache-control"] = SHORT_CACHE_CONTROL
    end

    [ status, headers, body ]
  end

  private
    def static_file_header?(headers)
      long = Rails.application.config.public_file_server.headers&.fetch("cache-control", nil)
      long.present? && headers["cache-control"] == long
    end

    def fingerprinted?(path)
      path.to_s.start_with?(*fingerprinted_prefixes)
    end

    def fingerprinted_prefixes
      @fingerprinted_prefixes ||= [
        "#{Rails.application.config.assets.prefix}/",
        "/#{ViteRuby.config.public_output_dir}/"
      ]
    end
end
