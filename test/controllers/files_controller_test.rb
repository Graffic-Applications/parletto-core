require "test_helper"

class FilesControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-files@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    log_in_as(@user)
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should create file" do
    # Note: This test may require actual file fixture
    skip "Requires file fixture setup"

    file = fixture_file_upload("files/test.pdf", "application/pdf")
    post organization_files_path(@organization), params: { file: file }

    assert_response :created
    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["sgid"]
  end

  test "should not create file that is too large" do
    skip "Requires file fixture setup"
    # Would need to create a file larger than MAX_FILE_SIZE
  end

  test "should generate download URL" do
    skip "Requires blob setup"
    # Would need to create a blob and test download URL generation
  end

  test "should delete file" do
    skip "Requires blob setup"
    # Would need to create a blob and test deletion
  end
end
