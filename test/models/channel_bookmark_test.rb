require "test_helper"

# A link in the bar under a channel's header. Only http and https
# URLs, a title of at most 80 characters, and at most 50 per channel.
class ChannelBookmarkTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("bookmarks-model-me@example.com", "Bookmarks Me")
    @organization = create_organization("Bookmarks Model Org")
    @channel = create_channel("bookmarks-model-room")
  end

  def bookmark(title: "Runbook", url: "https://example.com/runbook")
    @channel.channel_bookmarks.new(title: title, url: url, created_by: @user)
  end

  test "http and https URLs are accepted, stripped, in any case" do
    assert bookmark(url: "http://example.com").valid?
    assert bookmark(url: "HTTPS://Example.com/a?b=c#d").valid?
    assert_equal "https://example.com/x", bookmark(url: "  https://example.com/x \n").tap(&:valid?).url
  end

  test "other schemes, relative and malformed URLs are refused" do
    [ "javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(1)", "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox", "ftp://example.com/file", "mailto:a@example.com", "file:///etc/passwd", "//example.com",
      "/relative", "example.com", "https://", "http://exa mple.com", "" ].each do |url|
      record = bookmark(url: url)
      assert_not record.valid?, "#{url.inspect} should be refused"
      assert record.errors[:url].any?
    end
  end

  test "a title is required, squished and at most 80 characters" do
    assert_equal "Release plan", bookmark(title: "  Release \n plan ").tap(&:valid?).title
    assert_not bookmark(title: "  ").valid?
    assert bookmark(title: "x" * 80).valid?
    assert_not bookmark(title: "x" * 81).valid?
  end

  test "new bookmarks go last" do
    first = bookmark(title: "One").tap(&:save!)
    second = bookmark(title: "Two").tap(&:save!)

    assert_equal [ 0, 1 ], [ first.position, second.position ]
    assert_equal [ first, second ], @channel.channel_bookmarks.ordered.to_a
  end

  test "move_to puts a bookmark at an index and numbers the bar again" do
    one, two, three = %w[One Two Three].map { |title| bookmark(title: title).tap(&:save!) }
    # Positions with a gap and a duplicate, as a race could leave them
    one.update_column(:position, 4)
    two.update_column(:position, 4)
    three.update_column(:position, 9)

    three.move_to(0)
    assert_equal [ [ "Three", 0 ], [ "One", 1 ], [ "Two", 2 ] ], @channel.channel_bookmarks.ordered.pluck(:title, :position)
    assert_equal 0, three.position

    three.move_to(99)
    assert_equal %w[One Two Three], @channel.channel_bookmarks.ordered.pluck(:title)
    assert_equal 2, three.position

    one.move_to(1)
    assert_equal %w[Two One Three], @channel.channel_bookmarks.ordered.pluck(:title)
  end

  test "a channel holds at most 50 bookmarks" do
    50.times { |i| bookmark(title: "Link #{i}", url: "https://example.com/#{i}").save! }

    extra = bookmark(title: "One too many")
    assert_not extra.save
    assert_includes extra.errors.full_messages, "A channel can have at most 50 bookmarks"
    # Editing one at the cap still works
    assert @channel.channel_bookmarks.first.update(title: "Renamed")
  end

  test "deleting the channel row deletes its bookmarks" do
    bookmark.save!

    assert_difference -> { ChannelBookmark.count }, -1 do
      @channel.destroy
    end
  end
end
