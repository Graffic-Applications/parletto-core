# The words of the welcome DMs (WelcomeMessages), all in one place to edit.
# Each message is a list of lines, one paragraph each: a String, a Link to
# a page of the app, or an Array of them for a bulleted list.
module WelcomeCopy
  Link = Data.define(:text, :path)

  JUMP_TIP = "Press Ctrl+K (⌘K on a Mac) to jump to any channel or direct message".freeze

  module_function

  # To the person who created +organization+
  def organization_created(organization)
    base = "/organizations/#{organization.id}"
    [
      "Welcome to #{organization.name}! Parletto works once the people you work with are here too.",
      Link.new("Invite your team", "#{base}/settings/members"),
      "A few tips:",
      [
        Link.new("Create a channel for each project or topic", "#{base}/channels/new"),
        Link.new("Turn on notifications, or install the app on your phone, so new messages reach you",
          "/user/settings/notifications"),
        JUMP_TIP
      ]
    ]
  end

  # To someone who joined +organization+ with an invitation or an invite
  # link, and came into +channels+
  def member_joined(organization, channels)
    [
      "Welcome to #{organization.name}!",
      ("You're in #{channels.map { |channel| "##{channel.name}" }.to_sentence}." if channels.any?),
      "#{JUMP_TIP}."
    ].compact
  end
end
