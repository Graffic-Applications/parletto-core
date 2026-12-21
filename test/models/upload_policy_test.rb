require "test_helper"

# The seam a host plugs an upload or storage limit into (PCORE-703), and
# Organization#stored_bytes, which such a policy reads.
class UploadPolicyTest < ActiveSupport::TestCase
  setup do
    @organization = organizations(:one)
    @user = users(:one)
  end

  def args(**overrides)
    { organization: @organization, user: @user, byte_size: 1.megabyte, content_type: "image/png", kind: :attachment }.merge(overrides)
  end

  def upload(content, filename: "notes.txt", organization: @organization)
    file = Rack::Test::UploadedFile.new(StringIO.new(content), "text/plain", original_filename: filename)
    OrganizationFileUpload.call(file: file, organization: organization, user: @user)
  end

  test "by default every kind of upload is allowed" do
    UploadPolicy::KINDS.each do |kind|
      assert UploadPolicy.can_upload?(**args(kind: kind)).allowed?, kind
    end
    assert_nothing_raised { UploadPolicy.check!(**args) }
  end

  test "a denial carries the policy's reason, and check! raises it" do
    policy = DenyingPolicy.new("Uploads need a paid plan.")
    with_upload_policy(policy) do
      assert_equal "Uploads need a paid plan.", UploadPolicy.can_upload?(**args).reason
      error = assert_raises(UploadPolicy::Denied) { UploadPolicy.check!(**args(kind: :voice_clip, byte_size: "42")) }
      assert_equal "Uploads need a paid plan.", error.message
      assert_equal "upload_policy", error.code
    end
    assert_equal [ :can_upload?, args(kind: :voice_clip, byte_size: 42) ], policy.calls.last
  end

  test "false gets a default reason; an unknown kind is a bug" do
    with_upload_policy(Class.new { def self.can_upload?(**) = false }) do
      assert_equal UploadPolicy::DENIED_MESSAGE, UploadPolicy.can_upload?(**args).reason
    end
    assert_raises(ArgumentError) { UploadPolicy.can_upload?(**args(kind: :avatar)) }
  end

  test "a refused upload stores nothing" do
    with_upload_policy(DenyingPolicy.new("Full.")) do
      assert_no_difference -> { ActiveStorage::Blob.count } do
        assert_raises(UploadPolicy::Denied) { upload("hello") }
      end
    end
  end

  test "stored_bytes sums the organization's uploaded files, not icons, photos or other organizations'" do
    before = @organization.stored_bytes
    upload("a" * 100)
    upload("b" * 250, filename: "more.txt")
    upload("c" * 999, organization: organizations(:two))
    @organization.icon.attach(io: StringIO.new("i" * 500), filename: "icon.png", content_type: "image/png")

    assert_equal before + 350, @organization.stored_bytes
  end
end
