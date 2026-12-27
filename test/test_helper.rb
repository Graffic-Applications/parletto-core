ENV["RAILS_ENV"] ||= "test"
require_relative "../config/environment"
require "rails/test_help"
require_relative "test_helpers/session_test_helper"
require_relative "test_helpers/no_network"

# Build the Vite test bundle once, here in the parent process, before the
# parallel workers fork. vite_ruby's autoBuild lock only works inside one
# process, so on a cold checkout every worker would start its own build.
# Each build empties public/vite-test, so other workers would intermittently
# find no manifest. The build is skipped when the bundle is already fresh.
if ViteRuby.config.auto_build && !ViteRuby.instance.dev_server_running?
  ViteRuby.commands.build || abort("Vite build for tests failed, see the log above")
end

# And the Tailwind CSS (~150ms), which bin/rails test doesn't rebuild. Built
# before the classes a branch adds, it silently lacks them, and system tests
# then measure a different layout (PCORE-829: a stale build made #844's phone
# header 69px instead of 57px).
system(*Tailwindcss::Commands.compile_command(silent: true)) ||
  abort("Tailwind build for tests failed, see the log above")

module ActiveSupport
  class TestCase
    # Run tests in parallel with specified workers
    parallelize(workers: :number_of_processors)

    # Setup all fixtures in test/fixtures/*.yml for all tests in alphabetical order.
    fixtures :all

    # A Slack import dry run's copy of the database (SlackImport#on_scratch_copy)
    # is gone by teardown, so no fixture transaction is opened there to roll back
    skip_transactional_tests_for_database SlackImport::DRY_RUN_SHARD

    # Time.zone is per thread, and a parallel worker runs its tests one after
    # another on the same thread. A test that sets it (directly, or through a
    # request whose user_timezone cookie reaches ApplicationController#set_time_zone)
    # would otherwise hand that zone to the next test, so records loaded there
    # would render times with the wrong offset.
    setup { Time.zone = Time.zone_default }

    # Add more helper methods to be used by all tests here...

    # Runs the block as production does when no SMTP server is configured.
    def with_mail_not_configured
      Rails.configuration.x.mail_configured = false
      yield
    ensure
      Rails.configuration.x.mail_configured = nil
    end

    # Runs the block with PARLETTO_SIGNUP set to mode (open or invite_only).
    def with_signup(mode)
      previous = Rails.configuration.x.signup
      Rails.configuration.x.signup = mode
      yield
    ensure
      Rails.configuration.x.signup = previous
    end

    # Runs the block with a host's MembershipPolicy / UploadPolicy
    # (Rails.configuration.x.membership_policy / upload_policy) plugged in.
    def with_membership_policy(policy, &block)
      with_config(:membership_policy, policy, &block)
    end

    def with_upload_policy(policy, &block)
      with_config(:upload_policy, policy, &block)
    end

    def with_config(key, value)
      previous = Rails.configuration.x.public_send(key)
      Rails.configuration.x.public_send(:"#{key}=", value)
      yield
    ensure
      Rails.configuration.x.public_send(:"#{key}=", previous)
    end

    # A policy that refuses everything with +reason+, recording what it was asked
    class DenyingPolicy
      attr_reader :calls

      def initialize(reason)
        @reason = reason
        @calls = []
      end

      def can_add_member?(organization, user = nil)
        deny(:can_add_member?, organization, user)
      end

      def can_create_organization?(user)
        deny(:can_create_organization?, user)
      end

      def can_upload?(**args)
        deny(:can_upload?, args)
      end

      private

      def deny(*call)
        @calls << call
        PolicyDecision.deny(@reason)
      end
    end

    # Deletes every row, fixtures included, as on a fresh install.
    # The test's transaction rolls it back.
    def empty_database
      connection = ActiveRecord::Base.connection
      connection.disable_referential_integrity do
        (connection.tables - %w[ schema_migrations ar_internal_metadata ]).each do |table|
          connection.execute("DELETE FROM #{connection.quote_table_name(table)}")
        end
      end
    end
  end
end

def create_user(email, name)
  user = User.create!(
    email: email,
    name: name,
    password: "parletto-demo-42",
    password_confirmation: "parletto-demo-42"
  )
  @created_objects << user
  user
end

def create_organization(name)
  org = Organization.create!(name: name)
  @created_objects << org
  membership = OrganizationMembership.create!(user: @user, organization: org, role: "owner")
  @created_objects << membership
  # Organization automatically creates a General channel, track it
  general_channel = org.channels.find_by(name: "General")
  @created_objects << general_channel if general_channel
  org
end

def create_channel(name)
  channel = Channel.create!(name: name, organization: @organization, created_by: @user)
  @created_objects << channel
  channel
end

class ActiveSupport::TestCase
  def log_in_as(user)
    post session_path, params: { session: { email: user.email, password: "parletto-demo-42" } }

    follow_redirect! if response.redirect?

    # Automatically set the first organization in session if user has one
    # This mimics what set_current_organization does
    if user.organizations.any?
      session[:current_organization_id] = user.organizations.first.id
    end
  end
end
