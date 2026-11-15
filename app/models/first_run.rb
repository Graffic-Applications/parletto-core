# A fresh install: no accounts yet. The sign-up page then sets up the server,
# creating the first account (the instance admin, see SignupPolicy) and its
# workspace, with that account as the owner.
module FirstRun
  ALREADY_SET_UP_MESSAGE = "This server is already set up. Log in, or ask an organization owner to invite you.".freeze

  # Any number shared by every process: it names the PostgreSQL advisory lock.
  LOCK_KEY = 451_001

  class AlreadySetUp < StandardError; end

  def self.pending?
    !User.exists?
  end

  # Saves the first user and their organization, owner membership included.
  # Returns false (errors on the records) when either is invalid. Raises
  # AlreadySetUp when an account exists, also one created by a concurrent
  # request: the check runs in the transaction, under a lock.
  def self.set_up(user, organization)
    return false unless [ user.valid?, organization.valid? ].all?

    ActiveRecord::Base.transaction do
      lock
      raise AlreadySetUp if User.exists?

      user.save!
      organization.save!
      organization.organization_memberships.create!(user: user, role: "owner")
    end
    true
  end

  # SQLite transactions start with BEGIN IMMEDIATE, so writers already queue.
  # PostgreSQL needs a lock to queue on, as there is no row to lock yet.
  def self.lock
    connection = ActiveRecord::Base.connection
    connection.execute("SELECT pg_advisory_xact_lock(#{LOCK_KEY})") if connection.adapter_name.match?(/postg/i)
  end
  private_class_method :lock
end
