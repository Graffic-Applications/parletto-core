class Current < ActiveSupport::CurrentAttributes
  attribute :session
  # The bot a request authenticated as by its token (PCORE-254). It has no session.
  attribute :bot

  def user
    bot ? bot.user : session&.user
  end
end
