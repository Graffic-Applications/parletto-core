# The away email (AwayDigest, AwayDigestJob): the DMs and mentions someone
# missed in one organization, each with a link to the message. The footer
# link turns the email off without signing in, and so does a mail client's
# one-click unsubscribe (List-Unsubscribe-Post, RFC 8058).
class AwayDigestMailer < ApplicationMailer
  SNIPPET_LENGTH = 140

  helper_method :message_url, :conversation_name, :snippet

  def digest(digest)
    @digest = digest
    @user = digest.user
    @organization = digest.organization
    @unsubscribe_url = away_digest_unsubscribe_url(@user.away_digest_unsubscribe_token)

    headers["List-Unsubscribe"] = "<#{@unsubscribe_url}>"
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    mail to: @user.email, subject: AwayDigest.subject(digest)
  end

  private

  def conversation_name(channel)
    return "##{channel.name}" unless channel.dm?

    names = channel.dm_others(@user).order(:name).pluck(:name)
    names.empty? ? "Direct message" : "Direct message with #{names.to_sentence}"
  end

  # Plain text only, as in a push, and nothing from attachments but their being there
  def snippet(message)
    (message.plain_text.to_s.squish.presence || "Sent an attachment").truncate(SNIPPET_LENGTH)
  end

  # The message link (messageLinks.ts): its channel, or its thread for a reply
  def message_url(message)
    if message.thread_root_id
      organization_organization_channel_thread_url(@organization, message.channel_id, message.thread_root_id, message: message.id)
    else
      organization_organization_channel_url(@organization, message.channel_id, message: message.id)
    end
  end
end
