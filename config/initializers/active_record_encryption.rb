# Active Record encryption keys, used for two-factor secrets (PCORE-271).
#
# Keys set in the credentials (active_record_encryption.primary_key,
# deterministic_key and key_derivation_salt, from bin/rails
# db:encryption:init) win. Without them, the keys are derived from
# secret_key_base, so a Docker Compose install that only sets SECRET_KEY_BASE
# needs no new variables. Changing SECRET_KEY_BASE then makes the stored
# secrets unreadable: members sign in with a recovery code and set up
# two-factor sign-in again. See DEPLOYMENT.md.
Rails.application.configure do
  next if credentials.dig(:active_record_encryption, :primary_key).present?

  derive = ->(purpose) { key_generator.generate_key("active_record_encryption/#{purpose}", 32).unpack1("H*") }
  config.active_record.encryption.primary_key = derive.call("primary_key")
  config.active_record.encryption.deterministic_key = derive.call("deterministic_key")
  config.active_record.encryption.key_derivation_salt = derive.call("key_derivation_salt")
end
