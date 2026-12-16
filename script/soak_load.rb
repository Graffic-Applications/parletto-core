# Dev only: the load for the soak drill (PCORE-551) on a scratch Docker
# Compose install seeded by script/drill_seed.rb. Nothing runs it; it runs in
# a container of the app image on the install's network, next to the app:
#
#   docker run -d --name soak-clients --network <project>_default \
#     -v "$PWD/script/soak_load.rb:/soak/soak_load.rb:ro" -v "$PWD/drill_manifest.json:/soak/manifest.json:ro" \
#     -e SOAK_ROLE=clients -e SOAK_URL=http://web:80 <image> ruby -rbundler/setup /soak/soak_load.rb
#
# SOAK_ROLE=clients: 10 people signed in (slowly: logins are limited to 10 per
# 3 minutes per address) on Action Cable, posting, replying in threads,
# reacting, editing, mentioning and typing, about 0.7 messages a second in
# all; half of them hidden with a push subscription, so every message pushes;
# one upload a minute (every fifth at the upload limit) and one search a
# minute; plus one more person whose connection drops every few minutes.
# SOAK_ROLE=bots: two bots posting with their tokens, one message every ~6 s
# each.
#
# It prints one line per measurement, which the sampler reads back with
# docker logs: "LAT <kind> <seconds>" (post, reply, search, upload, bot,
# deliver: from posting to another client's socket), "HTTP <status> <what>"
# for anything but 2xx, and "STAT ..." every minute.

require "cgi"
require "json"
require "net/http"
require "securerandom"
require "socket"
require "websocket/driver"

$stdout.sync = true
BASE = URI(ENV.fetch("SOAK_URL", "http://web:80"))
MANIFEST = JSON.parse(File.read(ENV.fetch("SOAK_MANIFEST", "/soak/manifest.json")))
PASSWORD = MANIFEST.fetch("password")
ORG_ID = MANIFEST.fetch("organization_id")
# Every fifth upload; the 5 MB limit until PCORE-664 (now 50 MB), kept so
# soak numbers stay comparable
MAX_FILE = 5 * 1024 * 1024
WORDS = %w[deploy release build review merge branch ticket design meeting lunch coffee customer invoice
  dashboard metrics latency database index cache queue worker sprint roadmap feedback launch staging].freeze
EMOJIS = %w[👍 🎉 😂 ❤️ 👀 🚀 ✅ 🙏].freeze

def say(line) = puts("#{Time.now.utc.strftime("%H:%M:%S")} #{line}")
def sentence = Array.new(rand(4..16)) { WORDS.sample }.join(" ").capitalize + "."
def now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
def esc(text) = text.to_s.gsub("&", "&amp;").gsub("<", "&lt;").gsub(">", "&gt;").gsub('"', "&quot;")

# Cookies, CSRF token and timing for one person's (or bot's) HTTP requests
class Http
  attr_reader :cookies

  def initialize(bearer: nil)
    @cookies = {}
    @bearer = bearer
  end

  def request(method, path, json: nil, form: nil, accept: "application/json", what: path[%r{\A/[^?]*}], timeout: 60)
    req = Net::HTTP.const_get(method.capitalize).new(path)
    req["Accept"] = accept
    req["Host"] = BASE.host
    req["User-Agent"] = "Mozilla/5.0 (soak drill) Chrome/130.0.0.0 Safari/537.36"
    req["Authorization"] = "Bearer #{@bearer}" if @bearer
    req["X-CSRF-Token"] = @csrf if @csrf
    req["Cookie"] = @cookies.map { |k, v| "#{k}=#{v}" }.join("; ") if @cookies.any?
    if json
      req["Content-Type"] = "application/json"
      req.body = JSON.generate(json)
    end
    req.set_form(form, "multipart/form-data") if form
    started = now
    response = Net::HTTP.start(BASE.host, BASE.port, open_timeout: 10, read_timeout: timeout) { |h| h.request(req) }
    Array(response.get_fields("set-cookie")).each do |cookie|
      name, value = cookie.split(";", 2).first.split("=", 2)
      @cookies[name] = value
    end
    say "HTTP #{response.code} #{method.upcase} #{what}" unless response.code.start_with?("2", "3")
    [ response, now - started, (JSON.parse(response.body) rescue {}) ]
  rescue StandardError => e
    say "HTTP ERR #{method.upcase} #{what} #{e.class}: #{e.message}"
    [ nil, now - started, {} ]
  end

  def log_in(email)
    csrf_from(request(:get, "/login", accept: "text/html").first)
    response, _, body = request(:post, "/login", json: { session: { email: email, password: PASSWORD } })
    raise "login #{email}: #{response&.code} #{body}" unless response&.code == "200" && body["success"]

    # The token of the signed-in session, for the files endpoint
    csrf_from(request(:get, "/organizations/#{ORG_ID}", accept: "text/html").first)
    self
  end

  def csrf_from(page)
    token = page&.body.to_s[/<meta name="csrf-token" content="([^"]+)"/, 1]
    @csrf = CGI.unescapeHTML(token) if token
  end
end

# An Action Cable connection: subscribes, answers nothing but records when
# the server last pinged it and what it broadcast
class Cable
  attr_reader :url, :last_ping, :frames

  def initialize(cookies, on_frame)
    @url = "ws://#{BASE.host}:#{BASE.port}/cable"
    @socket = TCPSocket.new(BASE.host, BASE.port)
    @driver = WebSocket::Driver.client(self, protocols: [ "actioncable-v1-json" ])
    @driver.set_header("Cookie", cookies.map { |k, v| "#{k}=#{v}" }.join("; "))
    @driver.set_header("Origin", "http://#{BASE.host}")
    @on_frame = on_frame
    @frames = 0
    @last_ping = now
    @open = true
    @driver.on(:message) { |event| receive(event.data) }
    @driver.on(:close) { @open = false }
    @driver.start
    @reader = Thread.new do
      loop { @driver.parse(@socket.readpartial(16_384)) }
    rescue StandardError
      @open = false
    end
  end

  def write(data) = @socket.write(data)

  def open? = @open && now - @last_ping < 10

  def subscribe(identifier) = send_command("subscribe", identifier)

  def perform(identifier, data) = send_command("message", identifier, data: JSON.generate(data))

  # A network blip: the socket goes away without a close frame
  def drop!
    @open = false
    @socket.close
  rescue StandardError
    nil
  end

  private

  def send_command(command, identifier, **rest)
    @driver.text(JSON.generate({ command: command, identifier: JSON.generate(identifier), **rest }))
  rescue StandardError
    @open = false
  end

  def receive(data)
    frame = JSON.parse(data)
    case frame["type"]
    when "ping" then @last_ping = now
    when "disconnect" then @open = false
    when nil
      @frames += 1
      @on_frame&.call(frame["message"])
    end
  rescue JSON::ParserError
    nil
  end
end

POSTED = {} # message id => monotonic time it was posted, for delivery latency
POSTED_LOCK = Mutex.new

def delivered(message)
  return unless message.is_a?(Hash) && %w[new_message mention].include?(message["type"])

  at = POSTED_LOCK.synchronize { POSTED.delete(message["message_id"]) }
  say format("LAT deliver %.3f", now - at) if at
end

def posted(id)
  POSTED_LOCK.synchronize do
    POSTED[id] = now
    POSTED.shift while POSTED.size > 2_000
  end
end

# One person with the web app open
class Client
  attr_reader :email, :cable, :reconnects

  def initialize(email, hidden:)
    @email = email
    @hidden = hidden
    @reconnects = 0
    @mine = []
  end

  def start
    @http = Http.new.log_in(@email)
    _, _, body = @http.request(:get, "/api/v1/channels")
    @channels = Array(body["channels"]).map { |c| c["id"] }
    @names = (1..20).map { |i| "Drill User #{i}" }
    if @hidden
      @http.request(:post, "/api/v1/push_subscriptions", json: { push_subscription: {
        endpoint: "https://push.invalid/soak/#{SecureRandom.hex(8)}",
        keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" }
      } })
    end
    connect
    say "READY #{@email} #{@channels.size} channels#{" hidden" if @hidden}"
    self
  end

  def connect
    @cable&.drop!
    @cable = Cable.new(@http.cookies, method(:delivered).to_proc)
    @cable.subscribe(channel: "NotificationsChannel")
    @cable.subscribe(channel: "PresenceChannel", organization_id: ORG_ID)
    sleep 1 # performing before the subscription is confirmed finds none
    @cable.perform({ channel: "PresenceChannel", organization_id: ORG_ID }, action: "visibility", visible: !@hidden) if @hidden
    @typing = @channels.sample
    @cable.subscribe(channel: "TypingChannel", channel_id: @typing)
  rescue StandardError => e
    say "CABLE ERR #{@email} #{e.class}: #{e.message}"
  end

  def alive? = @cable&.open?

  def reconnect!
    @reconnects += 1
    say "RECONNECT #{@email}"
    connect
  end

  # One thing a person does: mostly post, sometimes reply, react or edit
  def act
    reconnect! unless alive?
    roll = rand
    if roll < 0.6 || @mine.empty?
      cid = @channels.sample
      typing(cid)
      text = sentence
      html = "<div>#{esc(text)}</div>"
      if rand < 0.12 && (name = @names.sample)
        span = %(<span class="mention">@#{name}</span>)
        html = %(<div><action-text-attachment content-type="text/x-mention" content="#{esc(span)}"></action-text-attachment> #{esc(text)}</div>)
      end
      post(cid, html, :post)
    elsif roll < 0.8
      cid, id = @mine.sample
      response, took, body = @http.request(:post, "/api/v1/channels/#{cid}/messages/#{id}/replies",
        json: { message: { content: "<div>#{esc(sentence)}</div>" } }, what: "replies")
      say format("LAT reply %.3f", took) if response&.code == "200"
      posted(body.dig("message", "id")) if body.dig("message", "id")
    elsif roll < 0.93
      cid, id = @mine.sample
      @http.request(:post, "/api/v1/channels/#{cid}/messages/#{id}/reactions", json: { emoji: EMOJIS.sample }, what: "reactions")
    else
      cid, id = @mine.last
      @http.request(:patch, "/api/v1/channels/#{cid}/messages/#{id}", json: { message: { content: "<div>#{esc(sentence)} (edited)</div>" } },
        what: "messages#update")
    end
    @cable.perform({ channel: "NotificationsChannel" }, action: "mark_as_read", channel_id: @channels.sample) if rand < 0.3
  end

  def post(cid, html, kind)
    response, took, body = @http.request(:post, "/api/v1/channels/#{cid}/messages", json: { message: { content: html } }, what: "messages#create")
    return unless response&.code == "200" && (id = body.dig("message", "id"))

    say format("LAT %s %.3f", kind, took)
    posted(id)
    @mine << [ cid, id ]
    @mine.shift while @mine.size > 50
  end

  # The composer pings every few seconds while there's text, then stops
  def typing(cid)
    return unless cid == @typing

    identifier = { channel: "TypingChannel", channel_id: cid }
    2.times do
      @cable.perform(identifier, action: "typing")
      sleep 1.5
    end
    @cable.perform(identifier, action: "stop")
  end

  def upload(size)
    bytes = Random.bytes(size)
    response, took, body = @http.request(:post, "/organizations/#{ORG_ID}/files", what: "files#create", timeout: 120,
      form: [ [ "file", StringIO.new(bytes), { filename: "soak-#{SecureRandom.hex(4)}.bin", content_type: "application/zip" } ] ])
    return unless response&.code == "201"

    say format("LAT upload %.3f", took)
    attributes = { contentType: "application/zip", filename: body["filename"], filesize: size, href: body["url"], url: body["url"], sgid: body["sgid"] }
    figure = %(<figure data-trix-attachment="#{esc(attributes.to_json)}" data-trix-content-type="application/zip" class="attachment attachment--file"></figure>)
    post(@channels.sample, "<div>#{esc(sentence)}</div>#{figure}", :post_file)
  end

  def search
    response, took, body = @http.request(:get, "/api/v1/messages/search?q=#{WORDS.sample}", what: "messages/search")
    say format("LAT search %.3f %d", took, Array(body["messages"]).size) if response&.code == "200"
  end
end

def forever(name, every)
  Thread.new do
    loop do
      started = now
      begin
        yield
      rescue StandardError => e
        say "LOOP ERR #{name} #{e.class}: #{e.message}"
      end
      sleep [ every.call - (now - started), 0.5 ].max
    end
  end
end

case ENV.fetch("SOAK_ROLE")
when "clients"
  emails = (5..15).map { |i| "drill#{i}@example.test" } # 2-4 have two-factor sign-in
  clients = []
  emails.each_with_index do |email, i|
    clients << Client.new(email, hidden: i.odd?).start
    sleep 20 # 9 logins in 3 minutes, under the limit of 10
  rescue StandardError => e
    say "START ERR #{email} #{e.class}: #{e.message}"
    sleep 20
    retry
  end
  blip = clients.pop
  clients.each { |client| forever("client #{client.email}", -> { rand(8.0..20.0) }) { client.act } }
  uploads = 0
  forever("upload", -> { 60 }) { clients.sample.upload((uploads += 1) % 5 == 0 ? MAX_FILE : rand(30_000..1_500_000)) }
  sleep 30
  forever("search", -> { 60 }) { clients.sample.search }
  # The blip: connected for 2-5 minutes, gone for 5-20 seconds
  forever("blip", -> { rand(120.0..300.0) }) do
    blip.cable.drop!
    sleep rand(5.0..20.0)
    blip.reconnect!
  end
  loop do
    sleep 60
    say "STAT alive=#{clients.count(&:alive?)}/#{clients.size} blip=#{blip.alive? ? 1 : 0} " \
      "reconnects=#{clients.sum(&:reconnects)} blip_reconnects=#{blip.reconnects} frames=#{clients.sum { |c| c.cable.frames }} " \
      "threads=#{Thread.list.size}"
  end
when "bots"
  bots = MANIFEST.fetch("bots").first(2).map do |bot|
    http = Http.new(bearer: bot.fetch("token"))
    _, _, body = http.request(:get, "/api/v1/channels")
    [ bot.fetch("name"), http, Array(body["channels"]).map { |c| c["id"] } ]
  end
  threads = bots.map do |name, http, channels|
    forever(name, -> { rand(5.0..7.0) }) do
      response, took, body = http.request(:post, "/api/v1/channels/#{channels.sample}/messages",
        json: { message: { content: "<div>#{esc(name)}: #{esc(sentence)}</div>" } }, what: "bot messages#create")
      say format("LAT bot %.3f %d", took, body.dig("message", "id").to_i) if response&.code == "200"
    end
  end
  threads.each(&:join)
else
  abort "soak_load: SOAK_ROLE is clients or bots"
end
