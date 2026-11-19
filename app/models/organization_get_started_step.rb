# One step of an organization's "Get started" card (see
# Api::V1::DashboardController#get_started). The row is written when the card
# first shows the step; completed_at is when its outcome happened (the first
# teammate joined, the first message was sent...), nil while it is open. So
# "where do new organizations stall" is one query:
#
#   SELECT step, COUNT(*) AS shown, COUNT(completed_at) AS done
#   FROM organization_get_started_steps GROUP BY step;
class OrganizationGetStartedStep < ApplicationRecord
  STEPS = %w[invite_team set_up_email create_channel send_message notifications organization_icon].freeze

  belongs_to :organization

  validates :step, inclusion: { in: STEPS }

  # Records the steps the card shows: inserts the ones not seen yet, and
  # fills in completed_at for those whose outcome has happened since.
  # +completed_at+ maps each shown step to its outcome's time, or nil.
  def self.record(organization, completed_at)
    completed_at = completed_at.transform_keys(&:to_s)
    recorded = where(organization: organization).pluck(:step, :completed_at).to_h
    now = Time.current

    new_rows = completed_at.except(*recorded.keys).map do |step, time|
      { organization_id: organization.id, step: step, completed_at: time, created_at: now }
    end
    insert_all(new_rows, unique_by: :index_organization_get_started_steps_on_organization_and_step) if new_rows.any?

    completed_at.each do |step, time|
      next unless time && recorded.key?(step) && recorded[step].nil?

      where(organization: organization, step: step, completed_at: nil).update_all(completed_at: time)
    end
  end
end
