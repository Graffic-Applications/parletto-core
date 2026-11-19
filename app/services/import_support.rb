# Shared by SlackImport and OrganizationImport
module ImportSupport
  private

  # An account for someone who arrives through an import. Nobody knows its
  # random password, so they sign in after a reset link or an invitation.
  # Returns the unsaved user when it is invalid, so the caller can count it.
  def build_imported_user(name:, email:, title: nil, pronouns: nil)
    user = new_imported_user(name: name, email: email, title: title, pronouns: pronouns)
    user.save
    user
  end

  # The same, unsaved. Its password is hashed already, which takes a quarter
  # of a second with production's bcrypt cost, so it saves fast.
  def new_imported_user(name:, email:, title: nil, pronouns: nil)
    password = SecureRandom.base58(32)
    User.new(name: name.to_s.truncate(50, omission: ""), email: email, password: password,
             password_confirmation: password,
             title: title.to_s.truncate(User::TITLE_MAX, omission: ""),
             pronouns: pronouns.to_s.truncate(User::PRONOUNS_MAX, omission: ""))
  end

  # Posts what nobody in the organization can be found for. Not an organization
  # member, so it can't be mentioned. Marked deleted so it can't sign in or ask
  # for a password reset; its name still shows.
  def find_or_create_placeholder(name:, email:)
    User.find_by(email: email) || begin
      password = SecureRandom.base58(48)
      User.create!(name: name, email: email, password: password,
                   password_confirmation: password, deleted_at: Time.current)
    end
  end

  # Creating messages bumped unread counts as they committed. Nobody should
  # open Parletto to thousands of unread imported messages.
  def mark_read(channel)
    now = Time.current
    channel.channel_memberships.update_all(last_read_at: now, unread_count: 0, updated_at: now)
    # Ids inline: PostgreSQL hashes an IN (subquery) against a scan of every
    # participation, which grows with each channel imported
    channel.messages.where.not(import_ref: nil).where(thread_root_id: nil).ids.each_slice(1000) do |root_ids|
      ThreadParticipation.where(root_message_id: root_ids, unread_count: 1..).update_all(unread_count: 0)
    end
    channel.update_column(:last_message_at, channel.messages.maximum(:created_at))
  end
end
