require "test_helper"

# Server admins see "Parletto X is available" through the organization JSON's
# update_available (UpdateNotice). The request only reads the cache; a miss
# enqueues UpdateCheckJob, which asks GitHub at most once a day.
class UpdateNoticeTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  GitHubResponse = Struct.new(:code, :body)
  NEWER = Gem::Version.new(Parletto::VERSION).segments.then { |major, minor, patch| "v#{major}.#{minor}.#{patch + 1}" }

  def setup
    @created_objects = []
    @github_calls = 0
    @cache = ActiveSupport::Cache::MemoryStore.new
    empty_database
    @user = create_user("update-owner@example.com", "Update Owner")
    @member = create_user("update-member@example.com", "Update Member")
    @organization = create_organization("Update Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  # GitHub's latest release, without the network; counts the requests
  def with_latest_release(tag, &block)
    response = GitHubResponse.new("200", { tag_name: tag }.to_json)
    Net::HTTP.stub(:start, ->(*_args, **_options) { @github_calls += 1; response }, &block)
  end

  # A request must never ask GitHub itself. Minitest::Assertion, because the
  # doctor's check rescues StandardError.
  def without_network(&block)
    Net::HTTP.stub(:start, ->(*_args, **_options) { raise Minitest::Assertion, "asked GitHub during a request" }, &block)
  end

  def with_env(name, value)
    previous = ENV[name]
    ENV[name] = value
    yield
  ensure
    ENV[name] = previous
  end

  def update_available
    without_network do
      Rails.stub(:cache, @cache) { get api_v1_organization_path(@organization), as: :json }
    end
    assert_response :success
    JSON.parse(response.body).dig("organization").fetch("update_available")
  end

  def run_check(tag = NEWER)
    with_latest_release(tag) do
      Rails.stub(:cache, @cache) { perform_enqueued_jobs(only: UpdateCheckJob) }
    end
  end

  test "a server admin sees the newer release once the job has asked GitHub" do
    log_in_as @user
    assert_enqueued_jobs 1, only: UpdateCheckJob do
      assert_nil update_available
    end
    # Waiting for the job: no second one
    assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }

    run_check
    assert_equal 1, @github_calls
    assert_equal({
      "version" => NEWER.delete_prefix("v"),
      "release_url" => "https://github.com/Graffic-Applications/parletto-core/releases/tag/#{NEWER}",
      "upgrade_url" => "https://parletto.com/docs/self-hosting/upgrading/"
    }, update_available)
  end

  test "asks GitHub at most once a day, a failure included" do
    log_in_as @user
    update_available
    Net::HTTP.stub(:start, ->(*_args, **_options) { @github_calls += 1; raise Net::OpenTimeout }) do
      Rails.stub(:cache, @cache) { perform_enqueued_jobs(only: UpdateCheckJob) }
    end
    assert_equal 1, @github_calls

    travel 23.hours do
      assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }
    end
    travel 25.hours do
      assert_enqueued_jobs(1, only: UpdateCheckJob) { assert_nil update_available }
      run_check
      assert_equal 2, @github_calls
      assert_equal NEWER.delete_prefix("v"), update_available["version"]
    end
  end

  test "nothing when this is the latest release or newer" do
    log_in_as @user
    update_available
    run_check("v#{Parletto::VERSION}")
    assert_nil update_available

    @cache.clear
    update_available
    run_check("v0.0.1")
    assert_nil update_available
  end

  test "members never get it, nor ask for it" do
    log_in_as @member
    assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }

    log_in_as @user
    update_available
    run_check
    log_in_as @member
    assert_nil update_available
  end

  test "an owner on a server with several organizations doesn't get it" do
    create_organization("Second Org")
    log_in_as @user
    with_env("PARLETTO_SERVER_ADMINS", nil) do
      assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }
    end
  end

  test "PARLETTO_UPDATE_CHECK=false or =0 turns it off: no notice and no job" do
    log_in_as @user
    update_available
    run_check
    %w[false 0 off].each do |value|
      with_env("PARLETTO_UPDATE_CHECK", value) do
        @cache.clear
        assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }
      end
    end
  end

  test "a host turns it off with config.x.update_notice = false" do
    log_in_as @user
    with_config(:update_notice, false) do
      assert_no_enqueued_jobs(only: UpdateCheckJob) { assert_nil update_available }
    end
    # Unset (an empty OrderedOptions) or true leaves it on
    with_config(:update_notice, true) do
      assert_enqueued_jobs(1, only: UpdateCheckJob) { update_available }
    end
  end

  test "the job does nothing when the check is off" do
    with_env("PARLETTO_UPDATE_CHECK", "0") do
      without_network { Rails.stub(:cache, @cache) { UpdateCheckJob.perform_now } }
    end
    assert_nil @cache.read(UpdateNotice::CACHE_KEY)
  end
end
