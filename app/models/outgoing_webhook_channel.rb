# A channel an outgoing webhook sends the messages of (PCORE-272)
class OutgoingWebhookChannel < ApplicationRecord
  belongs_to :outgoing_webhook
  belongs_to :channel

  validates :channel_id, uniqueness: { scope: :outgoing_webhook_id }
end
