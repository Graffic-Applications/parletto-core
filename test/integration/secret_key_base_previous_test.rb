require "test_helper"
require "open3"

# A planned change of SECRET_KEY_BASE with the old value in
# SECRET_KEY_BASE_PREVIOUS (PCORE-554). The keys are set up at boot, so each
# step is a bin/rails runner under its own keys, on a scratch SQLite database:
# key A writes, then key B reads it with and without PREVIOUS=A.
class SecretKeyBasePreviousTest < ActiveSupport::TestCase
  KEY_A = "a" * 128
  KEY_B = "b" * 128

  # Under key A: a member with two-factor sign-in, signed in, and a message
  # with a file
  WRITE = <<~'RUBY'
    ActiveRecord::Schema.verbose = false
    ActiveRecord::Tasks::DatabaseTasks.load_schema(ActiveRecord::Base.connection_db_config)
    user = User.create!(email: "rotate@example.com", name: "Rotate", password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42", otp_secret: ROTP::Base32.random)
    organization = Organization.create!(name: "Rotate Org")
    OrganizationMembership.create!(user: user, organization: organization, role: "owner")
    channel = Channel.create!(name: "rotate", organization: organization, created_by: user)
    ChannelMembership.create!(user: user, channel: channel)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("png bytes"), filename: "one.png",
      content_type: "image/png", key: "organizations/#{organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    html = %(<div>a file</div><action-text-attachment sgid="#{blob.attachable_sgid}" content-type="image/png" ) +
      %(url="https://cdn.example.com/#{blob.key}" filename="one.png" filesize="#{blob.byte_size}"></action-text-attachment>)
    message = MessageCreationService.create(user: user, channel: channel, organization: organization, params: { content: html })
    raise message.errors.full_messages.to_sentence unless message.persisted?

    webhook = OutgoingWebhook.new(organization: organization, created_by: user, name: "Hook", url: "https://hooks.example.com/x",
      token: "webhook-token", channels: [ channel ])
    webhook.save!(validate: false)

    jar = ActionDispatch::Request.new(Rails.application.env_config.dup).cookie_jar
    jar.signed[:session_id] = Session.create!(user: user, last_seen_at: Time.current).id
    puts JSON.generate(otp_secret: user.otp_secret, sgid: blob.attachable_sgid, signed_blob_id: blob.signed_id,
      session_cookie: jar[:session_id], key: blob.key, message_id: message.id)
  RUBY

  # Under key B: what reads, an edit, a download, then the cleanup
  READ = <<~'RUBY'
    written = JSON.parse(ENV.fetch("WRITTEN"))
    user = User.find_by!(email: "rotate@example.com")
    message = Message.find(written["message_id"])
    secret_key = -> { Parletto::Doctor.new.secret_key_results.map { |r| "#{r.status} #{r.message}" }.join("\n") }
    seen = {}
    seen[:otp_secret] = begin user.otp_secret rescue $!.class.name end
    seen[:located] = GlobalID::Locator.locate_signed(written["sgid"], for: ActionText::Attachable::LOCATOR_NAME)&.key
    seen[:signed_blob] = ActiveStorage::Blob.find_signed(written["signed_blob_id"])&.key
    seen[:webhook_token] = begin OutgoingWebhook.sole.token rescue $!.class.name end
    seen[:rendered] = message.content.body.attachables.grep(ActiveStorage::Blob).map(&:key)
    seen[:secret_key] = secret_key.call

    status, headers, = Rack::MockRequest.new(Rails.application).get("http://www.example.com/uploads/#{written["key"]}",
      "HTTP_COOKIE" => "session_id=#{CGI.escape(written["session_cookie"])}").then { |r| [ r.status, r.headers ] }
    seen[:download] = status
    seen[:downloaded] = Rack::MockRequest.new(Rails.application).get(headers["location"]).body if status == 302
    seen[:cookie_resigned] = Array(headers["set-cookie"]).any? { |cookie| cookie.match?(/\Asession_id=[^;]/) }

    if ENV["SECRET_KEY_BASE_PREVIOUS"]
      relinked = AttachmentRelink.relink(message.content.read_attribute_before_type_cast(:body),
        organization_id: message.channel.organization_id)
      seen[:relink_changed] = relinked.changed
      result = MessageEditService.update(message: message, params: { content: message.content.body.to_trix_html.sub("a file", "the file") },
        user: user, organization: message.channel.organization)
      raise result.errors.to_sentence unless result.success
      seen[:after_edit] = message.reload.content.embeds.map { |embed| embed.blob.key }
      seen[:file_kept] = ActiveStorage::Blob.find_by(key: written["key"])&.service&.exist?(written["key"])

      # The cleanup in DEPLOYMENT.md
      AttachmentEmbedBackfill.run
      User.where.not(otp_secret: nil).find_each(&:encrypt)
      OutgoingWebhook.find_each(&:encrypt)
      current_key = ActiveRecord::Encryption::DerivedSecretKeyProvider.new(ActiveRecord::Encryption.config.primary_key)
      seen[:webhook_token_current_key] = ActiveRecord::Encryption.encryptor
        .decrypt(OutgoingWebhook.sole.read_attribute_before_type_cast(:token), key_provider: current_key)
      seen[:after_cleanup] = secret_key.call
    end
    puts JSON.generate(seen)
  RUBY

  # SCHEMA: bin/ci-pg points it at a PostgreSQL dump; the scratch database
  # is SQLite, so it loads db/schema.rb
  def rails(env, *args)
    Open3.capture2e({ "RAILS_ENV" => "test", "DATABASE_URL" => "sqlite3:#{@database}", "SCHEMA" => nil,
      "SECRET_KEY_BASE_PREVIOUS" => nil }.merge(env),
      Rails.root.join("bin/rails").to_s, *args, chdir: Rails.root.to_s)
  end

  def runner(env, script)
    output, status = rails(env, "runner", script)
    assert status.success?, output
    JSON.parse(output.lines.last)
  end

  setup do
    @dir = Dir.mktmpdir
    @database = File.join(@dir, "rotate.sqlite3")
    @written = runner({ "SECRET_KEY_BASE" => KEY_A }, WRITE)
  end

  teardown do
    FileUtils.rm_rf(@dir)
  end

  test "with SECRET_KEY_BASE_PREVIOUS, what key A signed and encrypted reads under key B" do
    env = { "SECRET_KEY_BASE" => KEY_B, "SECRET_KEY_BASE_PREVIOUS" => KEY_A, "WRITTEN" => JSON.generate(@written) }

    output, status = rails(env, "parletto:key_check")
    assert status.success?, output
    assert_match(/\AWARN  Secret key  A two-factor secret and a message attachment's signed id only read under SECRET_KEY_BASE_PREVIOUS: /, output.lines.last)

    seen = runner(env, READ)
    assert_equal @written["otp_secret"], seen["otp_secret"]
    assert_equal "webhook-token", seen["webhook_token"]
    assert_equal @written["key"], seen["located"]
    assert_equal @written["key"], seen["signed_blob"]
    assert_equal [ @written["key"] ], seen["rendered"]
    assert_match(/\Awarn A two-factor secret and a message attachment's signed id only read under SECRET_KEY_BASE_PREVIOUS/, seen["secret_key"])
    # Still signed in, and the session cookie is re-signed under key B
    assert_equal 302, seen["download"]
    assert_equal "png bytes", seen["downloaded"]
    assert seen["cookie_resigned"]

    # Re-signed under key B on the next save, and the file stays
    assert seen["relink_changed"]
    assert_equal [ @written["key"] ], seen["after_edit"]
    assert seen["file_kept"]
    assert_equal "ok The data matches SECRET_KEY_BASE: a two-factor secret decrypts and a message attachment's signed id verifies, " \
      "under the current key alone, so SECRET_KEY_BASE_PREVIOUS can be removed.", seen["after_cleanup"]
    assert_equal "webhook-token", seen["webhook_token_current_key"]
  end

  test "without SECRET_KEY_BASE_PREVIOUS, key B reads none of it and key_check fails" do
    env = { "SECRET_KEY_BASE" => KEY_B, "WRITTEN" => JSON.generate(@written) }

    output, status = rails(env, "parletto:key_check")
    assert_equal 1, status.exitstatus, output
    assert_match(/\AFAIL  Secret key  A two-factor secret does not decrypt: #{Regexp.escape(Parletto::Doctor::SECRET_KEY_MISMATCH)}\.$/, output.lines.last)

    seen = runner(env, READ)
    assert_equal "ActiveRecord::Encryption::Errors::Decryption", seen["otp_secret"]
    assert_equal "ActiveRecord::Encryption::Errors::Decryption", seen["webhook_token"]
    assert_nil seen["located"]
    assert_nil seen["signed_blob"]
    assert_empty seen["rendered"]
    # Signed out: a file is a 404
    assert_equal 404, seen["download"]
  end
end
