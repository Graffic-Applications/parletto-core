# After a planned change of SECRET_KEY_BASE, the old value in
# SECRET_KEY_BASE_PREVIOUS keeps what was signed under it working: attachment
# sgids in messages (so an edit keeps their files), signed blob ids and other
# message verifiers, and sessions and cookies. Two-factor secrets are in
# config/initializers/active_record_encryption.rb. Everything new is signed
# with the current key only. Once AttachmentEmbedBackfill has re-signed the
# messages and parletto:doctor's Secret key check no longer mentions it, the
# variable can go. The Web Push key always follows the current key.
Rails.application.configure do
  next unless (previous = ENV["SECRET_KEY_BASE_PREVIOUS"].presence)

  old = key_generator(previous)

  # ActiveStorage, token_for, signed_id and the like
  message_verifiers.rotate(secret_key_base: previous)

  # globalid doesn't use message_verifiers: its railtie builds this same
  # verifier from the current key unless one is configured
  config.global_id.verifier = GlobalID::Verifier.new(key_generator.generate_key("signed_global_ids"))
    .rotate(old.generate_key("signed_global_ids"))

  # The session cookie is signed; read and re-written under the current key
  cipher = config.action_dispatch.encrypted_cookie_cipher || "aes-256-gcm"
  config.action_dispatch.cookies_rotations.tap do |cookies|
    cookies.rotate :signed, old.generate_key(config.action_dispatch.signed_cookie_salt)
    cookies.rotate :encrypted, old.generate_key(config.action_dispatch.authenticated_encrypted_cookie_salt,
      ActiveSupport::MessageEncryptor.key_len(cipher))
  end
end
