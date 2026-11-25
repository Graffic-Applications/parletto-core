require "test_helper"

class CableConfigTest < ActiveSupport::TestCase
  # Every message writes one Solid Cable row per recipient (about 36 a second
  # for 20 people posting once a second, in the PCORE-551 soak), and nothing
  # reads a row again once the pollers have passed it: a day's retention kept
  # ~3 GB in production_cable.sqlite3.
  test "production keeps WebSocket broadcasts for an hour, not a day" do
    options = Rails.application.config_for(:cable, env: "production")
    config = SolidCable::Configuration.new(**options)

    assert_equal "solid_cable", options[:adapter]
    assert_equal 1.hour, config.message_retention
    assert config.autotrim?
  end
end
