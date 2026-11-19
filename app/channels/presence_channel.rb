# Tells the members of an organization who of them is connected right now.
# Subscribe with { organization_id }; the subscription itself is
# what makes the current user online there (see Presence).
#
# On subscribe the client gets { type: "online", user_ids } with everyone
# online, then { type: "presence", user_id, online } as members come and go.
# Users who turned presence_visible off still see others but never show up.
# The first message also has statuses: { user_id => status } with everyone's
# custom status, and { type: "status", user_id, status } follows each change.
#
# A guest hears only about the people they share a channel or DM with, and
# only those people hear about the guest (Presence.visible_users).
#
# The client performs visibility({ visible }) when its page is shown or hidden.
# A hidden page stays online for the others but no longer counts
# as looking, so WebPushJob pushes to the phone instead (Presence.active?).
#
# Membership is checked again on every update relayed and every heartbeat, so
# someone removed from the organization stops hearing about it and drops out.
class PresenceChannel < ApplicationCable::Channel
  periodically :heartbeat, every: Presence::HEARTBEAT

  def subscribed
    @organization = current_user.organizations.find_by(id: params[:organization_id])
    return reject unless @organization

    @subscription_id = SecureRandom.uuid
    @visible = true
    stream_from Presence.stream(@organization.id), ->(message) { relay(message) }, coder: ActiveSupport::JSON

    came_online = Presence.connect(@organization.id, current_user.id, @subscription_id, visible: @visible)
    Presence.broadcast(@organization.id, current_user, true) if came_online
    transmit({ type: "online", user_ids: Presence.online_user_ids(@organization, current_user), statuses: Presence.statuses(@organization, current_user) })
  end

  def unsubscribed
    leave
  end

  def heartbeat
    return unless @subscription_id
    return leave unless member?

    # Hidden or not, an open tab means they are not away (AwayDigestJob)
    current_user.touch_last_active!
    came_online = Presence.connect(@organization.id, current_user.id, @subscription_id, visible: @visible)
    Presence.broadcast(@organization.id, current_user, true) if came_online
  end

  def visibility(data)
    @visible = data["visible"] != false
    heartbeat
  end

  private

  def member?
    current_user.organization_memberships.exists?(organization_id: @organization.id)
  end

  def relay(message)
    if !member?
      leave
    elsif !message["user_id"] || Presence.visible_to?(@organization, current_user, message["user_id"])
      transmit(message)
    end
  end

  def leave
    return unless @subscription_id

    went_offline = Presence.disconnect(@organization.id, current_user.id, @subscription_id)
    Presence.broadcast(@organization.id, current_user, false) if went_offline
    @subscription_id = nil
    stop_all_streams
  end
end
