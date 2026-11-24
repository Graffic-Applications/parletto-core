# Who may see the server's configuration (Settings → Server health, read
# through /api/v1/server_health): an owner of the organization when it is the
# only one on the server, or anyone whose email is in PARLETTO_SERVER_ADMINS
# (comma-separated, any case). On a host with several organizations an owner
# runs only their own, so the server's settings stay hidden from them.
module ServerAdmin
  def self.allowed?(user, organization, env: ENV)
    return false unless user

    listed?(user, env: env) ||
      (organization.present? && user.owner_of?(organization) && Organization.limit(2).count == 1)
  end

  def self.listed?(user, env: ENV)
    emails(env: env).include?(user.email.to_s.strip.downcase)
  end

  def self.emails(env: ENV)
    env["PARLETTO_SERVER_ADMINS"].to_s.split(",").map { |email| email.strip.downcase }.reject(&:empty?)
  end
end
