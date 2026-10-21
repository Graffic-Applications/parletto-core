# Configure ViteRuby to match Vite's actual protocol
# Vite serves HTTPS only when local mkcert certs exist and DEV_HOST is not set
# (same rule as config/puma.rb and vite.config.mts). Otherwise it serves HTTP,
# e.g. on a fresh clone without certs, or behind a tunnel that handles TLS.
#
# Note: This file is loaded by ViteRuby before Rails initializes,
# so we can only check ENV variables, not Rails.application or Rails.env
dev_host = ENV["DEV_HOST"]
root = File.expand_path("..", __dir__)
certs_present = File.exist?(File.join(root, "localhost-key.pem")) &&
                File.exist?(File.join(root, "localhost.pem"))

# Get the config hash and create an unfrozen copy
config = ViteRuby.config.instance_variable_get(:@config).dup
# Override the https setting from vite.json
config["https"] = certs_present && !dev_host
# Update the config with the new unfrozen hash
ViteRuby.config.instance_variable_set(:@config, config)
