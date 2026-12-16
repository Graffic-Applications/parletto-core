# "Parletto": who the welcome DMs come from (WelcomeMessages), as Slackbot
# in Slack. One user row for the whole server, flagged bot like a bot's own
# user (see Bot): it is in no organization, isn't listed with the members,
# gets no email and can't log in. It has no Bot row and no token, so nothing
# would read a reply: its DMs are read-only (Channel#read_only?). Found by
# its reserved address, and created the first time it sends.
module SystemSender
  NAME = "Parletto".freeze
  EMAIL = "parletto@system.parletto.invalid".freeze

  module_function

  def user
    User.find_by(email: EMAIL) || create_user
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid
    # Created at the same moment by another request
    User.find_by!(email: EMAIL)
  end

  def user?(user)
    !!user&.bot? && user.email == EMAIL
  end

  def create_user
    password = SecureRandom.base58(48)
    User.create!(bot: true, name: NAME, email: EMAIL, password: password, password_confirmation: password)
  end
  private_class_method :create_user
end
