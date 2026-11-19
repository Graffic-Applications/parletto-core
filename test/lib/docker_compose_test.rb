require "test_helper"

# docker-compose.yml is what self-hosters run (see "Self-host with Docker" in
# README.md), and bin/restore waits for its healthcheck with `up --wait`.
class DockerComposeTest < ActiveSupport::TestCase
  test "the healthcheck asks Puma on port 3000, not Thruster" do
    compose = YAML.load_file(Rails.root.join("docker-compose.yml"))
    check = compose.dig("services", "web", "healthcheck", "test")

    # With TLS_DOMAIN set, Thruster answers http://localhost/up with 421
    # Misdirected Request, so a check through port 80 is always unhealthy.
    assert_equal [ "CMD", "curl", "-fsS", "http://localhost:3000/up" ], check
  end
end
