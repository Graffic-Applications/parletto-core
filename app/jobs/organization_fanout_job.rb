# Sends one payload to every member of an organization when there are too
# many of them to do in the request: its member list or its user groups
# changed (MembershipBroadcast, PCORE-652)
class OrganizationFanoutJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  def perform(organization, payload)
    MembershipBroadcast.deliver_to_organization_now(organization, payload)
  end
end
