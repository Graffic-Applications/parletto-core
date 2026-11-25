# Active Record encryption keys, used for two-factor secrets.
#
# Keys set in the credentials (active_record_encryption.primary_key,
# deterministic_key and key_derivation_salt, from bin/rails
# db:encryption:init) win. Without them, the keys are derived from
# secret_key_base, so a Docker Compose install that only sets SECRET_KEY_BASE
# needs no new variables. Changing SECRET_KEY_BASE then makes the stored
# secrets unreadable: members sign in with a recovery code and set up
# two-factor sign-in again, unless the old value is in
# SECRET_KEY_BASE_PREVIOUS (see config/initializers/secret_key_base_previous.rb).
# See DEPLOYMENT.md.
Rails.application.configure do
  next if credentials.dig(:active_record_encryption, :primary_key).present?

  derive = ->(generator, purpose) { generator.generate_key("active_record_encryption/#{purpose}", 32).unpack1("H*") }
  config.active_record.encryption.primary_key = derive.call(key_generator, "primary_key")
  config.active_record.encryption.deterministic_key = derive.call(key_generator, "deterministic_key")
  config.active_record.encryption.key_derivation_salt = derive.call(key_generator, "key_derivation_salt")

  # Secrets encrypted under SECRET_KEY_BASE_PREVIOUS still decrypt; new ones
  # use the current key. The key is the one DerivedSecretKeyProvider would
  # derive from that key's primary_key and key_derivation_salt. Nothing is
  # encrypted deterministically, so no deterministic key is needed.
  next unless (previous = ENV["SECRET_KEY_BASE_PREVIOUS"].presence)

  old = key_generator(previous)
  ActiveSupport.on_load(:active_record_encryption) do
    key = ActiveSupport::KeyGenerator.new(derive.call(old, "primary_key"), hash_digest_class: config.hash_digest_class)
      .generate_key(derive.call(old, "key_derivation_salt"), cipher.key_length)
    config.previous = [ { key_provider: ActiveRecord::Encryption::KeyProvider.new(ActiveRecord::Encryption::Key.new(key)) } ]
  end
end
