# encoding: utf-8

# Seeds the fictional "Northwind Studio" workspace the app store screenshots
# in mobile/store/screenshots/ were taken from (PCORE-579). Every person,
# message and file in it is made up.
#
#   bin/rails runner script/store_screenshots_seed.rb
#
# Sign in as maya@northwind.example / store-screenshots-1. Messages are dated
# the last hour, so seed a fresh database right before capturing.

require "action_dispatch/testing/integration"
require "json"

demo_files = Rails.root.join("mobile/store/demo")
abort "store_screenshots_seed: Northwind Studio already exists" if Organization.exists?(slug: "northwind-studio")

PASSWORD = "store-screenshots-1".freeze
organization = Organization.create!(name: "Northwind Studio", slug: "northwind-studio")
# Under the key layout /uploads serves icons from
organization.icon.attach(io: File.open(demo_files.join("northwind-icon.png")), filename: "northwind-icon.png",
  content_type: "image/png", key: "organizations/#{organization.id}/icons/#{SecureRandom.base36(28)}")
people = {
  maya: "Maya Chen", priya: "Priya Raman", jordan: "Jordan Ellis", sam: "Sam Okafor",
  lena: "Lena Vogel", diego: "Diego Martín", ava: "Ava Brooks"
}.to_h do |key, name|
  user = User.create!(name: name, email: "#{key}@northwind.example", password: PASSWORD,
    password_confirmation: PASSWORD, last_organization: organization)
  OrganizationMembership.create!(organization: organization, user: user, role: key == :maya ? "owner" : "member")
  # Under the key layout /uploads serves photos from; credits in mobile/store/README.md
  user.photo.attach(io: File.open(demo_files.join("avatars/#{key}.jpg")), filename: "#{key}.jpg",
    content_type: "image/jpeg", key: "users/#{user.id}/photos/#{SecureRandom.base36(28)}")
  [ key, user ]
end
maya, priya, jordan, sam, lena, diego, ava = people.values_at(:maya, :priya, :jordan, :sam, :lena, :diego, :ava)

channel = ->(name, description, members) do
  record = Channel.create!(organization: organization, name: name, description: description,
    kind: :public_channel, created_by: maya)
  members.each { |user| ChannelMembership.find_or_create_by!(channel: record, user: user) }
  record
end
# No description: on a phone it would truncate the name in the header
launch = channel.call("Launch", nil, people.values)
# Every organization starts with a General channel everyone joins
general = organization.channels.find_by!(name: "General")
general.update!(description: "Studio-wide announcements")
design = channel.call("Design", "Work in progress, crits and inspiration", [ maya, priya, lena, ava ])
engineering = channel.call("Engineering", "Builds, deploys and code review", [ maya, jordan, sam, diego ])
random = channel.call("Random", "Lunch spots, playlists and dogs", people.values)

# The last message is a few minutes old, so "today at" and "minutes ago"
# labels agree with the device clock. Seed again right before capturing.
morning = Time.current - 61.minutes
post = ->(user, in_channel, minutes, html, thread_root: nil) do
  at = morning + minutes.minutes
  Message.create!(user: user, channel: in_channel, content: html, thread_root: thread_root, created_at: at, updated_at: at)
end

post.call(sam, general, 0, "<div>Morning all ☀️ Coffee machine on 3 is fixed.</div>")
post.call(lena, general, 6, "<div>Studio photo day moved to Thursday at 2pm.</div>")
post.call(jordan, engineering, 4, "<div>Staging is green again after the image pipeline fix.</div>")
post.call(diego, random, 10, "<div>New taco place on Fifth is very good 🌮</div>")
post.call(ava, design, 12, "<div>Uploaded the new type specimens to the shared drive.</div>")
post.call(lena, design, 14, "<div>Final launch banners are ready for review.</div>")
post.call(diego, engineering, 18, "<div>Launch checklist: CDN warmed up, redirects tested ✅</div>")
post.call(sam, general, 20, "<div>Launch party Friday at 5pm on the roof 🥂</div>")

post.call(maya, launch, 1, "<div>Plan for the week: content freeze Wednesday, QA Thursday, ship Friday 🗓️</div>")
post.call(sam, launch, 3, "<div>Product page copy is in review with legal.</div>")
post.call(ava, launch, 8, "<div>New hero illustrations are exported 🎨</div>")
post.call(jordan, launch, 15, "<div>Release candidate for the spring site is up on staging.</div>")
root = post.call(priya, launch, 22, "<div>Homepage hero is final 🎉 Can everyone give it one last look before we ship on <strong>Friday</strong>?</div>")
post.call(sam, launch, 31, "<div>Copy deck is updated with the new pricing.</div>")
post.call(lena, launch, 36, "<div>Product photos are retouched and in the assets folder 📸</div>")
replies = [
  [ jordan, 24, "<div>Looks great on mobile. The CTA could use a bit more contrast.</div>" ],
  [ ava, 27, "<div>Agreed, I bumped it to our darker coral. Pushing now.</div>" ],
  [ diego, 29, "<div>Lighthouse score is 98 on the new build 🚀</div>" ],
  [ maya, 33, "<div>Approved! Let's ship it Friday morning.</div>" ]
].map { |user, minutes, html| post.call(user, launch, minutes, html, thread_root: root) }

[ [ jordan, "🎉" ], [ sam, "🎉" ], [ diego, "🎉" ], [ ava, "❤️" ], [ lena, "❤️" ] ].each do |user, emoji|
  Reaction.create!(message: root, user: user, emoji: emoji)
end

# The image goes through the upload endpoint as Priya, then into a DM the
# way the composer sends it: a Trix figure with the upload's url and sgid.
# The session runs in its own thread: its requests reset the runner's
# execution context, which breaks every later query on this one.
ActionController::Base.allow_forgery_protection = false
uploaded = Thread.new do
  session = ActionDispatch::Integration::Session.new(Rails.application)
  session.host! "localhost"
  session.post "/login", params: { session: { email: priya.email, password: PASSWORD } }
  abort "store_screenshots_seed: login answered #{session.response.status}" unless session.response.redirect?
  upload = Rack::Test::UploadedFile.new(demo_files.join("launch-moodboard.png"), "image/png", original_filename: "launch-moodboard.png")
  session.post "/organizations/#{organization.id}/files", params: { file: upload }, headers: { "Accept" => "application/json" }
  abort "store_screenshots_seed: upload answered #{session.response.status}" unless session.response.status == 201
  JSON.parse(session.response.body)
end.value
attributes = { contentType: uploaded["content_type"], filename: uploaded["filename"], filesize: uploaded["byte_size"],
               href: uploaded["url"], url: uploaded["url"], sgid: uploaded["sgid"] }.compact
figure = %(<figure data-trix-attachment="#{ERB::Util.html_escape(attributes.to_json)}" data-trix-content-type="image/png" class="attachment attachment--preview"></figure>)

dm = Channel.find_or_create_dm([ maya.id, priya.id ], organization)
post.call(maya, dm, 38, "<div>Hey! Do you have the moodboard for the launch campaign?</div>")
post.call(priya, dm, 41, "<div>Here it is, fresh from this morning 🎨</div>#{figure}")
post.call(maya, dm, 44, "<div>Love the coral and gold together. Sending it to the client now.</div>")
post.call(priya, dm, 45, "<div>Perfect, thank you! 🙌</div>")

[ [ jordan, "<div>Can you review my PR when you have a sec?</div>" ], [ lena, "<div>Thursday works for the photo shoot!</div>" ] ]
  .each_with_index do |(user, html), index|
    post.call(user, Channel.find_or_create_dm([ maya.id, user.id ], organization), 50 + index * 3, html)
  end
post.call(maya, Channel.find_or_create_dm([ maya.id, sam.id, diego.id ], organization), 56, "<div>Lunch at the taco place?</div>")

# A mention of Maya, in the composer's markup, for Home's recent mentions
mention = %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Maya Chen</span>","contentType":"text/x-mention"}'></figure>)
Mention.create!(user: maya, message: post.call(jordan, engineering, 48,
  "<div>Release notes are drafted. #{mention} can you sign off before Friday?</div>"))

# Maya has read everything in #launch and the thread; the other channels and
# two DMs keep a few unread messages for the badges
Channel.where(organization: organization).find_each do |record|
  membership = ChannelMembership.find_by(channel: record, user: maya) or next
  membership.update!(last_read_at: record.messages.maximum(:created_at) || Time.current, unread_count: 0)
end
ThreadParticipation.find_or_create_by!(root_message: root, user: maya).update!(last_read_at: replies.last.created_at)
ChannelMembership.find_by!(channel: general, user: maya).update!(last_read_at: morning, unread_count: 2)
ChannelMembership.find_by!(channel: design, user: maya).update!(last_read_at: morning, unread_count: 2)
[ jordan, lena ].each do |user|
  ChannelMembership.find_by!(channel: Channel.find_or_create_dm([ maya.id, user.id ], organization), user: maya)
    .update!(last_read_at: morning, unread_count: 1)
end

puts "Seeded Northwind Studio (organization #{organization.id}): sign in as #{maya.email} / #{PASSWORD}"
puts "launch #{launch.id}, thread root #{root.id}, Priya DM #{dm.id}"
