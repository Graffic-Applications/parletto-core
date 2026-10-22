require "test_helper"

class ActiveStorageR2InitializerTest < ActiveSupport::TestCase
  INITIALIZER = Rails.root.join("config/initializers/active_storage_r2.rb")

  test "does not mention R2 when the local service is in use" do
    assert_not_includes boot_log_with(:local), "[R2]"
  end

  test "logs the R2 note when the r2 service is in use" do
    assert_includes boot_log_with(:r2), "[R2] Active Storage configured for R2"
  end

  private

  def boot_log_with(service)
    config = Rails.application.config.active_storage
    original_service = config.service
    original_logger = Rails.logger
    io = StringIO.new
    config.service = service
    Rails.logger = ActiveSupport::Logger.new(io)
    load INITIALIZER
    io.string
  ensure
    config.service = original_service
    Rails.logger = original_logger
  end
end
