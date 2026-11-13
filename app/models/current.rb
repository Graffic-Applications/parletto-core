class Current < ActiveSupport::CurrentAttributes
  attribute :session
  # The bot a request authenticated as by its token. It has no session.
  attribute :bot

  def user
    bot ? bot.user : session&.user
  end
end
