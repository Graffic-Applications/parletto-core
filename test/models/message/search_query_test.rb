require "test_helper"

# PCORE-200: in: and from: filters in the message search box
class Message::SearchQueryTest < ActiveSupport::TestCase
  def parse(raw)
    Message::SearchQuery.new(raw).to_h
  end

  test "plain text has no filters" do
    assert_equal({ text: "deploy notes", channel_name: nil, author_prefix: nil }, parse("deploy notes"))
    assert_not Message::SearchQuery.new("deploy").filtered?
  end

  test "takes in: and from: out of the text, anywhere in it" do
    assert_equal({ text: "deploy notes", channel_name: "general", author_prefix: "ana" },
                 parse("deploy in:general notes from:ana"))
    assert Message::SearchQuery.new("in:general").filtered?
  end

  test "drops a leading # from the channel and @ from the author, keeps case" do
    assert_equal({ text: "", channel_name: "General", author_prefix: "Ana" }, parse("IN:#General FROM:@Ana"))
  end

  test "quotes allow spaces" do
    assert_equal({ text: "x", channel_name: "release planning", author_prefix: "ana l" },
                 parse(%(in:"release planning" from:"ana l" x)))
  end

  test "the last filter of a kind wins" do
    assert_equal "random", parse("in:general in:random").fetch(:channel_name)
  end

  test "an empty filter or one inside a word stays text" do
    assert_equal({ text: "in:# from:\"\" login:ana", channel_name: nil, author_prefix: nil },
                 parse("in:# from:\"\" login:ana"))
  end
end
