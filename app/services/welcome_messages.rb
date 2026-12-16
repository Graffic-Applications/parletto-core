# Welcome DMs from Parletto (SystemSender), as Slackbot's in Slack
# (PCORE-645): whoever creates an organization gets one with an "Invite your
# team" link and a few tips, and whoever joins one with an invitation or an
# invite link gets a shorter one naming the channels they came into. The
# words are in WelcomeCopy.
#
# Posted by the app's own paths (sign-up, creating an organization, accepting
# an invitation, joining with a link), never by a model callback, so
# db/seeds.rb, the script/*_seed.rb scripts, fixtures and imports, which
# create organizations and members through the models, get none.
#
# The DM counts as unread like any other, and reaches open tabs over the
# cable; it sends no push notification or email.
module WelcomeMessages
  module_function

  def post_organization_created(user:, organization:)
    post(user: user, organization: organization, lines: WelcomeCopy.organization_created(organization))
  end

  # After +user+ joined +organization+: names the channels they are in there
  def post_member_joined(user:, organization:)
    channels = organization.channels.non_direct.active
      .where(id: user.channel_memberships.select(:channel_id))
      .order(:created_at, :id).to_a
    post(user: user, organization: organization, lines: WelcomeCopy.member_joined(organization, channels))
  end

  # The message posted, or nil
  def post(user:, organization:, lines:)
    return if user.bot?

    sender = SystemSender.user
    channel = Channel.find_or_create_dm([ user.id, sender.id ], organization)
    message = channel.messages.create(user: sender, content: html_for(lines))
    return unless message.persisted?

    MessageNotificationService.broadcast(message: message, organization: organization)
    message
  end

  def html_for(lines)
    lines.map do |line|
      if line.is_a?(Array)
        "<ul>#{line.map { |item| "<li>#{inline_html(item)}</li>" }.join}</ul>"
      else
        "<div>#{inline_html(line)}</div>"
      end
    end.join
  end

  def inline_html(line)
    if line.is_a?(WelcomeCopy::Link)
      %(<a href="#{ERB::Util.html_escape(line.path)}">#{ERB::Util.html_escape(line.text)}</a>)
    else
      ERB::Util.html_escape(line)
    end
  end
end
