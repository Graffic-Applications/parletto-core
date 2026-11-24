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

  # README "Use PostgreSQL": bin/backup and bin/restore run pg_dump and
  # pg_restore in the service named db, with the web service's DATABASE_URL.
  test "the PostgreSQL file adds a db service the web service waits for and connects to" do
    compose = YAML.load_file(Rails.root.join("docker-compose.postgres.yml"))
    db = compose.dig("services", "db")
    web = compose.dig("services", "web")

    assert_equal "postgres:16", db["image"]
    assert_equal "service_healthy", web.dig("depends_on", "db", "condition")
    user, database = db["environment"].values_at("POSTGRES_USER", "POSTGRES_DB")
    assert_equal "postgres://#{user}:${POSTGRES_PASSWORD}@db:5432/#{database}", web.dig("environment", "DATABASE_URL")
    assert_includes db["volumes"], "parletto_postgres:/var/lib/postgresql/data"
  end
end
