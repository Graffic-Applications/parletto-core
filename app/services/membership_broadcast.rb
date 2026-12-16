# Tells users over their NotificationsChannel stream that a list they see
# changed, so open tabs and devices refetch it instead of waiting for a
# reload (PCORE-651). The payload only names the change: clients fetch the
# list again through the API, which checks access as usual.
#
# Callers run after commit, so the refetch finds what changed.
module MembershipBroadcast
  # The organizations switcher: the user joined, left or was removed from an
  # organization, it was renamed or deleted, or their role there changed
  def self.organizations_changed(user_ids, organization_id:)
    deliver(user_ids, type: "organizations_changed", organization_id: organization_id)
  end

  # +user_ids+ is an id, an array of them or a relation selecting them
  def self.deliver(user_ids, payload)
    User.where(id: user_ids).select(:id).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: payload)
    end
  end
  private_class_method :deliver
end
