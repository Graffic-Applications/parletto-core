require "test_helper"
require "open3"

class CableBroadcastFlushTest < ActiveSupport::TestCase
  # A runner that broadcasts and exits at once, as parletto:reset_password
  # does after signing someone out. Solid Cable's writer is stubbed to record
  # what it would write, so no cable database is needed.
  SCRIPT = <<~RUBY
    ActionCable.server.config.cable = { "adapter" => "solid_cable" }
    SolidCable.define_singleton_method(:autotrim?) { false }
    SolidCable::Message.define_singleton_method(:broadcast_batch) do |batch|
      File.write(ENV.fetch("WRITTEN"), batch.map(&:channel).join(","), mode: "a")
    end
    ActionCable.server.broadcast("action_cable/session-gid", { type: "disconnect", reconnect: false })
  RUBY

  test "a short-lived process writes its Solid Cable broadcasts before it exits" do
    Dir.mktmpdir do |dir|
      written = File.join(dir, "written")
      output, status = Open3.capture2e({ "RAILS_ENV" => "test", "WRITTEN" => written },
        Rails.root.join("bin/rails").to_s, "runner", SCRIPT, chdir: Rails.root.to_s)

      assert status.success?, output
      assert_equal "action_cable/session-gid", File.exist?(written) && File.read(written)
    end
  end

  test "leaves other adapters alone" do
    server = ActionCable::Server::Base.new
    server.config.cable = { "adapter" => "test" }
    server.define_singleton_method(:pubsub) { raise "pubsub should not be touched" }

    assert_nothing_raised { CableBroadcastFlush.call(server) }
  end
end
