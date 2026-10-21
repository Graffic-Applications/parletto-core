require "test_helper"
require "minitest/mock"

class SeedsTest < ActiveSupport::TestCase
  SEEDS = Rails.root.join("db/seeds.rb")

  test "seeds create no demo users in production" do
    assert_no_difference -> { User.count } do
      load_seeds_as("production")
    end
    assert_nil User.find_by(email: "alice@example.com")
    assert_nil Organization.find_by(slug: "sample-org")
  end

  test "seeds run without error in test" do
    assert_no_difference -> { User.count } do
      load_seeds_as("test")
    end
  end

  test "seeds create demo users in development" do
    assert_difference -> { User.count }, 4 do
      load_seeds_as("development")
    end
    alice = User.find_by!(email: "alice@example.com")
    organization = Organization.find_by!(slug: "sample-org")
    assert_equal "owner", OrganizationMembership.find_by!(user: alice, organization: organization).role
  end

  private
    def load_seeds_as(env)
      Rails.stub(:env, ActiveSupport::EnvironmentInquirer.new(env)) do
        capture_io { load SEEDS }
      end
    end
end
