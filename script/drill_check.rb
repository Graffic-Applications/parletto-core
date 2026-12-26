# Dev only: checks an install seeded by script/drill_seed.rb (PCORE-550),
# e.g. after bin/restore into a fresh stack. Runs in the container, against
# the app it serves on DRILL_URL:
#
#   docker compose cp script/drill_check.rb web:/tmp/drill_check.rb
#   docker compose cp drill_manifest.json web:/tmp/drill_manifest.json
#   docker compose exec -e DRILL_MANIFEST=/tmp/drill_manifest.json -e DRILL_URL=http://localhost:80 \
#     web bin/rails runner /tmp/drill_check.rb
#
# Prints the fingerprint (counts, files on disk) and one PASS/FAIL line per
# check, and exits non-zero if any failed. DRILL_COUNTS=min allows tables to
# have grown since the manifest (a backup taken while the app was in use).

require "digest"
require "json"
require "net/http"
require "rotp"

manifest = JSON.parse(File.read(ENV.fetch("DRILL_MANIFEST")))
BASE_URL = URI(ENV.fetch("DRILL_URL", "http://localhost:80"))
PASSWORD = manifest.fetch("password")
conn = ActiveRecord::Base.connection
@failures = 0

def check(name)
  started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  detail = yield
  puts format("PASS %s%s [%.1fs]", name, (" (#{detail})" if detail.is_a?(String)), Process.clock_gettime(Process::CLOCK_MONOTONIC) - started)
rescue StandardError => e
  @failures += 1
  puts "FAIL #{name}: #{e.message}"
end

def expect!(condition, message)
  raise message unless condition
end

# Keeps cookies and the CSRF token of the last HTML page
class Client
  def initialize(bearer: nil)
    @cookies = {}
    @bearer = bearer
  end

  def get(path, accept: nil, follow: 3)
    req = Net::HTTP::Get.new(path)
    req["Accept"] = accept if accept
    response = request(req)
    if response.is_a?(Net::HTTPRedirection) && follow.positive?
      location = URI.join(BASE_URL, response["location"])
      raise "redirected off the app to #{location}" unless location.host == BASE_URL.host
      return get(location.request_uri, accept: accept, follow: follow - 1)
    end
    token = response.body.to_s[/<meta name="csrf-token" content="([^"]+)"/, 1] if response["content-type"].to_s.start_with?("text/html")
    @csrf = CGI.unescapeHTML(token) if token
    response
  end

  def json(path)
    response = get(path, accept: "application/json")
    raise "GET #{path} answered #{response.code}" unless response.code == "200"
    JSON.parse(response.body)
  end

  def post_json(path, body)
    req = Net::HTTP::Post.new(path)
    req["Content-Type"] = "application/json"
    req["Accept"] = "application/json"
    req["X-CSRF-Token"] = @csrf if @csrf
    req.body = JSON.generate(body)
    response = request(req)
    [ response, (JSON.parse(response.body) rescue {}) ]
  end

  def log_in(email, otp_secret: nil)
    get("/login")
    response, body = post_json("/login", session: { email: email, password: PASSWORD })
    raise "password step answered #{response.code}: #{body}" unless response.code == "200" && body["success"]
    if body["two_factor_required"]
      raise "asked for a code, but no secret to make one" unless otp_secret
      response, body = post_json("/login/two-factor", otp_code: ROTP::TOTP.new(otp_secret).at(Time.current + 30))
      raise "code step answered #{response.code}: #{body}" unless response.code == "200" && body["success"]
    elsif otp_secret
      raise "two-factor sign-in is on, but the password alone signed in"
    end
    self
  end

  private

  def request(req)
    req["User-Agent"] = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    req["Authorization"] = "Bearer #{@bearer}" if @bearer
    req["Cookie"] = @cookies.map { |k, v| "#{k}=#{v}" }.join("; ") if @cookies.any?
    response = Net::HTTP.start(BASE_URL.host, BASE_URL.port, read_timeout: 60) { |http| http.request(req) }
    Array(response.get_fields("set-cookie")).each do |cookie|
      name, value = cookie.split(";", 2).first.split("=", 2)
      @cookies[name] = value
    end
    response
  end
end

storage = Rails.root.join("storage")
disk_files = Dir.glob("#{storage}/**/*", File::FNM_DOTMATCH).select { |p| File.file?(p) && !p.include?(".sqlite3") && !p.end_with?(".last-backup", ".keep") }
fingerprint = {
  users: User.count, bots: Bot.count, two_factor_users: User.where.not(otp_enabled_at: nil).count,
  push_subscriptions: PushSubscription.count, channels: Channel.count, messages: Message.count,
  message_edits: MessageEdit.count, reactions: Reaction.count, mentions: Mention.count,
  blobs: ActiveStorage::Blob.count, blob_bytes: ActiveStorage::Blob.sum(:byte_size),
  embeds: ActiveStorage::Attachment.where(name: "embeds").count,
  files_on_disk: disk_files.size, bytes_on_disk: disk_files.sum { |p| File.size(p) }
}
puts "FINGERPRINT #{JSON.generate(fingerprint)}"

check "row counts match the seed manifest" do
  min = ENV["DRILL_COUNTS"] == "min"
  changes = manifest.fetch("counts").filter_map do |table, count|
    now = conn.table_exists?(table) ? conn.select_value("SELECT COUNT(*) FROM #{conn.quote_table_name(table)}").to_i : -1
    # This check's own sign-ins add sessions (and audit events)
    grows = min || %w[sessions audit_events].include?(table)
    [ table, count, now ] unless now == count || (grows && now > count)
  end
  expect!(changes.empty?, changes.map { |t, c, n| "#{t} #{c} -> #{n}" }.join(", "))
  "#{manifest["counts"].size} tables, #{manifest["counts"].values.sum} rows#{" (or more)" if min}"
end

check "one file on disk per blob, same bytes" do
  expect!(disk_files.size == fingerprint[:blobs], "#{disk_files.size} files on disk, #{fingerprint[:blobs]} blobs")
  expect!(fingerprint[:bytes_on_disk] == fingerprint[:blob_bytes], "#{fingerprint[:bytes_on_disk]} bytes on disk, blobs say #{fingerprint[:blob_bytes]}")
  "#{disk_files.size} files, #{fingerprint[:blob_bytes] / 1024 / 1024} MB"
end

check "every blob's file matches its checksum" do
  service = ActiveStorage::Blob.service
  bad = []
  ActiveStorage::Blob.find_each do |blob|
    path = service.path_for(blob.key.sub(%r{\Aorganizations/}, ""))
    bad << blob.id unless File.exist?(path) && Digest::MD5.file(path).base64digest == blob.checksum
  end
  expect!(bad.empty?, "#{bad.size} blobs missing or changed, e.g. #{bad.first(5).join(", ")}")
  "#{ActiveStorage::Blob.count} blobs"
end

check "every embedded file still resolves to its blob" do
  missing = 0
  messages = 0
  ActionText::RichText.where(record_type: "Message").where("body LIKE '%action-text-attachment sgid=%'").find_each do |rich|
    messages += 1
    missing += rich.body.attachables.count { |a| !a.is_a?(ActiveStorage::Blob) }
  end
  expect!(missing.zero?, "#{missing} attachments no longer resolve (MissingAttachable/RemoteImage)")
  "#{messages} file messages"
end

check "parletto:key_check" do
  output = `bin/rails parletto:key_check 2>&1`
  expect!($?.success?, output.strip)
  output.lines.map(&:strip).join("; ")
end

owner = nil
check "owner logs in over HTTP" do
  owner = Client.new.log_in(manifest.fetch("owner"))
  owner.json("/api/v1/users/current").dig("user", "email") || "signed in"
end

check "search finds the rare word" do
  found = owner.json("/api/v1/messages/search?q=#{manifest.fetch("rare_word")}").fetch("messages").size
  expect!(found == manifest.fetch("rare_count"), "found #{found}, seeded #{manifest["rare_count"]}")
  common = owner.json("/api/v1/messages/search?q=deploy").fetch("messages").size
  expect!(common.positive?, "a common word found nothing")
  "#{found} rare, #{common} on the first page for a common word"
end

manifest.fetch("files").first(8).each do |file|
  check "file #{file["blob_id"]} (#{file["byte_size"]} bytes) renders in its message and downloads" do
    message = Message.find(file["message_id"])
    html = message.content.to_s
    expect!(html.include?("/uploads/#{file["blob_key"]}") || html.include?(file["blob_key"]), "the message's HTML has no link to #{file["blob_key"]}")
    response = owner.get("/uploads/#{file["blob_key"]}")
    expect!(response.code == "200", "GET /uploads/#{file["blob_key"]} answered #{response.code}")
    expect!(Digest::SHA256.hexdigest(response.body) == file["sha256"], "got #{response.body.bytesize} bytes with another SHA-256")
    nil
  end
end

manifest.fetch("bots").each do |bot|
  check "#{bot["name"]} signs in with its token" do
    body = Client.new(bearer: bot["token"]).json("/api/v1/channels")
    "#{body.fetch("channels").size} channels"
  end
end

manifest.fetch("two_factor").each do |user|
  check "#{user["email"]} signs in with password and code" do
    Client.new.log_in(user["email"], otp_secret: user["otp_secret"])
    nil
  end
end

# The daily expired-session cleanup runs first, as it would at 3am UTC with
# the app up (PCORE-742): it keeps a subscription whose session is still
# signed in. After the row counts, so the sessions it may delete don't count.
CleanupExpiredSessionsJob.perform_now
manifest.fetch("push").each do |sub|
  check "push subscription of #{sub["email"]} kept" do
    expect!(PushSubscription.joins(:user).where(endpoint: sub["endpoint"], users: { email: sub["email"] }).exists?, "gone")
    nil
  end
end

puts @failures.zero? ? "ALL PASS" : "#{@failures} FAILED"
exit(@failures.zero? ? 0 : 1)
