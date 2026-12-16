# A member's choice among the buttons of a bot's message (Message#buttons).
# One per member and message: choosing again replaces the row, so the
# newest id is always the newest choice and the bot reads each from GET
# /api/v1/bot/events with clicks_after once.
class ButtonClick < ApplicationRecord
  belongs_to :message
  belongs_to :user

  validates :button_id, presence: true

  # Records +user+'s choice of +button_id+. Choosing the button they already
  # chose changes nothing and returns false, so a retry or a double click is
  # no new event.
  def self.choose!(message:, user:, button_id:)
    transaction(requires_new: true) do
      current = lock.find_by(message: message, user: user)
      next false if current&.button_id == button_id

      current&.destroy!
      create!(message: message, user: user, button_id: button_id, clicked_at: Time.current)
      true
    end
  rescue ActiveRecord::RecordNotUnique
    # The same person clicking in two tabs at once: the other click won
    false
  end

  # The message's buttons and choices to everyone in its channel, after a
  # click or after the bot changed the buttons
  def self.broadcast_update(message)
    message.button_clicks.reset
    message.channel.broadcast_to_recipients({
      type: "button_update",
      channel_id: message.channel_id,
      message_id: message.id,
      buttons: message.buttons,
      button_choices: message.button_choices
    })
  end
end
