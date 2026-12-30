# Be sure to restart your server when you modify this file.

# Define an application-wide content security policy.
# See the Securing Rails Applications Guide for more information:
# https://guides.rubyonrails.org/security.html#content-security-policy-header

Rails.application.configure do
  config.content_security_policy do |policy|
    policy.default_src :self
    policy.font_src    :self, :data
    policy.object_src  :none
    policy.base_uri    :self
    policy.form_action :self

    # Get CDN host from credentials for CSP (e.g., "assets.example.com")
    cdn_host = Rails.application.credentials.dig(:asset_cookie, :cdn_host)
    cdn_domain = cdn_host&.split(".")&.last(2)&.join(".") # Extract base domain

    # Images: Allow self, data URIs, blob, assets CDN, and jsdelivr for emoji images
    img_sources = [ :self, :data, :blob, "https://cdn.jsdelivr.net" ]
    img_sources << "https://*.#{cdn_domain}" if cdn_domain
    policy.img_src(*img_sources)

    # Media: Same as images for audio/video attachments
    media_sources = [ :self, :blob ]
    media_sources << "https://*.#{cdn_domain}" if cdn_domain
    policy.media_src(*media_sources)

    # Scripts: Allow self with nonce support
    policy.script_src  :self

    # Styles: Allow self
    # unsafe-inline needed for some inline styles from React and ActionText
    policy.style_src   :self, :unsafe_inline

    # Connect: Allow self for API calls, ActionCable WebSockets, and R2 for file uploads
    policy.connect_src :self, "ws://localhost:*", "wss://localhost:*"

    # Frames: only the click-to-play YouTube and Vimeo players in link
    # previews (nothing loads from them before the click)
    policy.frame_src :self, "https://www.youtube-nocookie.com", "https://player.vimeo.com"

    # Frame ancestors: Prevent clickjacking
    policy.frame_ancestors :none

    # Development-specific overrides
    if Rails.env.development?
      # Allow Vite dev server for hot module replacement
      vite_host = "http://#{ViteRuby.config.host_with_port}"
      vite_ws = "ws://#{ViteRuby.config.host_with_port}"
      vite_wss = "wss://#{ViteRuby.config.host_with_port}"

      # Allow tunnel host for WebSocket connections (including Vite port for HMR)
      dev_host = ENV["DEV_HOST"] || Rails.application.credentials.dig(:dev_host)
      vite_port = ViteRuby.config.port

      connect_sources = [ :self, "ws://localhost:*", "wss://localhost:*", vite_host, vite_ws, vite_wss ]
      if dev_host
        # Allow connections to dev host (port 443 via Cloudflare Tunnel)
        # Vite Ruby will proxy HMR through Rails, so we need the main domain
        connect_sources << "wss://#{dev_host}"
        connect_sources << "https://#{dev_host}"
        # Also allow direct Vite port connections (fallback, though should use Rails proxy)
        connect_sources << "wss://#{dev_host}:#{vite_port}"
        connect_sources << "https://#{dev_host}:#{vite_port}"
      end

      policy.script_src  :self, :unsafe_eval, vite_host
      policy.style_src   :self, :unsafe_inline, vite_host
      policy.connect_src(*connect_sources)
    end

    # Test environment: Allow blob for test scripts
    if Rails.env.test?
      policy.script_src :self, :blob
    end

    # Production: Allow WebSocket connections to the app domain and CDN
    # Note: R2 URLs are still allowed in connect_src for file uploads (PUT requests)
    if Rails.env.production?
      connect_sources = [ :self, "wss://*", "https://*.r2.cloudflarestorage.com", "https://*.cloudflarestorage.com" ]
      connect_sources << "https://*.#{cdn_domain}" if cdn_domain
      policy.connect_src(*connect_sources)
    end

    # Uncomment to report CSP violations to a specific endpoint
    # policy.report_uri "/csp-violation-report-endpoint"
  end

  # Generate a fresh random nonce per request for permitted inline scripts.
  # (The session id is nil before the session is written, which produced an
  # empty 'nonce-' and blocked the inline script; it also repeats across requests.)
  config.content_security_policy_nonce_generator = ->(request) { SecureRandom.base64(16) }
  config.content_security_policy_nonce_directives = %w[script-src]

  # Report violations without enforcing the policy (useful for testing)
  # Set to false to enforce the policy
  config.content_security_policy_report_only = Rails.env.development?
end
