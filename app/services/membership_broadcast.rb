# Tells users over their NotificationsChannel stream that a list they see
# changed, so open tabs and devices refetch it instead of waiting for a
# reload (PCORE-651). The payload only names the change: clients fetch the
# list again through the API, which checks access as usual.
#
# Callers run after commit, so the refetch finds what changed.
module MembershipBroadcast
  BATCH_KEY = :membership_broadcast_batch

  # The organizations switcher: the user joined, left or was removed from an
  # organization, it was renamed or deleted, or their role there changed
  def self.organizations_changed(user_ids, organization_id:)
    deliver(user_ids, type: "organizations_changed", organization_id: organization_id)
  end

  # Someone joined or left +channel+: its Members list and the @-mention
  # suggestions of everyone who can see it refetch (PCORE-652). Beyond
  # MessageNotificationService.inline_recipient_limit of them it goes from
  # ChannelFanoutJob.
  def self.channel_members_changed(channel)
    return pending[:channels][channel.id] = channel if pending

    channel.broadcast_to_recipients({
      type: "channel_members_changed",
      channel_id: channel.id,
      organization_id: channel.organization_id
    })
  end

  # Someone joined or left +organization+, or became or stopped being a
  # guest: the @-mention suggestions list its members outside the channel
  # too, so every member's refetch
  def self.organization_members_changed(organization)
    return pending[:organizations][organization.id] = organization if pending

    deliver_to_organization(organization, type: "organization_members_changed", organization_id: organization.id)
  end

  # A user group was created, renamed, deleted or had its members changed:
  # the groups offered after "@" refetch
  def self.user_groups_changed(organization)
    return pending[:user_groups][organization.id] = organization if pending

    deliver_to_organization(organization, type: "user_groups_changed", organization_id: organization.id)
  end

  # Holds the channel, organization and user group changes made in the block
  # and sends one of each when it ends, so adding fifty people or an import
  # is one refetch, not fifty. A channel in an organization whose members
  # changed needs none of its own: the client refetches every member list on
  # organization_members_changed.
  def self.batch
    return yield if pending

    ActiveSupport::IsolatedExecutionState[BATCH_KEY] = { channels: {}, organizations: {}, user_groups: {} }
    begin
      yield
    ensure
      held = pending
      ActiveSupport::IsolatedExecutionState[BATCH_KEY] = nil
      held[:organizations].each_value { |organization| organization_members_changed(organization) }
      held[:channels].each_value do |channel|
        channel_members_changed(channel) unless held[:organizations].key?(channel.organization_id)
      end
      held[:user_groups].each_value { |organization| user_groups_changed(organization) }
    end
  end

  def self.pending
    ActiveSupport::IsolatedExecutionState[BATCH_KEY]
  end
  private_class_method :pending

  # Every member of +organization+, from OrganizationFanoutJob when there
  # are more than MessageNotificationService.inline_recipient_limit
  def self.deliver_to_organization(organization, payload)
    if organization.organization_memberships.count > MessageNotificationService.inline_recipient_limit
      OrganizationFanoutJob.perform_later(organization, payload)
    else
      deliver_to_organization_now(organization, payload)
    end
  end
  private_class_method :deliver_to_organization

  def self.deliver_to_organization_now(organization, payload)
    deliver(organization.organization_memberships.select(:user_id), payload)
  end

  # +user_ids+ is an id, an array of them or a relation selecting them
  def self.deliver(user_ids, payload)
    User.where(id: user_ids).select(:id).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: payload)
    end
  end
  private_class_method :deliver
end
