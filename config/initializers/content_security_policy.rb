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

    # Images: Allow self, data URIs, and R2 storage
    # R2 uses *.r2.cloudflarestorage.com for presigned URLs
    policy.img_src     :self, :data, :blob, "https://*.r2.cloudflarestorage.com", "https://*.cloudflarestorage.com"

    # Media: Same as images for audio/video attachments
    policy.media_src   :self, :blob, "https://*.r2.cloudflarestorage.com", "https://*.cloudflarestorage.com"

    # Scripts: Allow self with nonce support
    policy.script_src  :self

    # Styles: Allow self and CDN for Plyr player
    # unsafe-inline needed for some inline styles from React and ActionText
    policy.style_src   :self, :unsafe_inline, "https://cdn.jsdelivr.net"

    # Connect: Allow self for API calls, ActionCable WebSockets, and R2 for file uploads
    policy.connect_src :self, "ws://localhost:*", "wss://localhost:*"

    # Frame ancestors: Prevent clickjacking
    policy.frame_ancestors :none

    # Development-specific overrides
    if Rails.env.development?
      # Allow Vite dev server for hot module replacement
      vite_host = "http://#{ViteRuby.config.host_with_port}"
      vite_ws = "ws://#{ViteRuby.config.host_with_port}"

      policy.script_src  :self, :unsafe_eval, vite_host
      policy.style_src   :self, :unsafe_inline, "https://cdn.jsdelivr.net", vite_host
      policy.connect_src :self, "ws://localhost:*", "wss://localhost:*", vite_host, vite_ws
    end

    # Test environment: Allow blob for test scripts
    if Rails.env.test?
      policy.script_src :self, :blob
    end

    # Production: Allow WebSocket connections to the app domain
    if Rails.env.production?
      policy.connect_src :self, "wss://*", "https://*.r2.cloudflarestorage.com", "https://*.cloudflarestorage.com"
    end

    # Uncomment to report CSP violations to a specific endpoint
    # policy.report_uri "/csp-violation-report-endpoint"
  end

  # Generate session nonces for permitted inline scripts and styles.
  # This allows specific inline scripts/styles to run while blocking others.
  config.content_security_policy_nonce_generator = ->(request) { request.session.id.to_s }
  config.content_security_policy_nonce_directives = %w[script-src]

  # Report violations without enforcing the policy (useful for testing)
  # Set to false to enforce the policy
  config.content_security_policy_report_only = Rails.env.development?
end
