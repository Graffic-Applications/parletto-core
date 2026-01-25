# Configure ViteRuby to match Vite's actual protocol
# When DEV_HOST is set, Vite runs on HTTP (tunnel handles TLS)
# When DEV_HOST is not set, vite.json settings are used (HTTPS if certs exist)
#
# Note: This file is loaded by ViteRuby before Rails initializes,
# so we can only check ENV variables, not Rails.application or Rails.env
dev_host = ENV["DEV_HOST"]

# Only modify config when DEV_HOST is set (tunnel mode)
# When DEV_HOST is not set, vite.json already has the correct settings
if dev_host
  # Get the config hash and create an unfrozen copy
  config = ViteRuby.config.instance_variable_get(:@config).dup
  # Override https setting from vite.json when behind tunnel
  # Vite runs on HTTP because tunnel handles TLS
  config["https"] = false
  # Update the config with the new unfrozen hash
  ViteRuby.config.instance_variable_set(:@config, config)
end
