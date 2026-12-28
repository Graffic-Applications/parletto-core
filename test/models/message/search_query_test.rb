require "test_helper"

# in: and from: filters in the message search box
class Message::SearchQueryTest < ActiveSupport::TestCase
  # The in: and from: keys; the date, has: and in:@ filters are tested on their own below
  def parse(raw)
    Message::SearchQuery.new(raw).to_h.slice(:text, :channel_name, :author_prefix)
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

  test "plain text has none of the new filters either" do
    query = Message::SearchQuery.new("deploy")
    assert_equal [ nil, nil, nil, false ], [ query.dm_member_prefix, query.before, query.after, query.has_link ]
  end

  test "in:@ names a DM by a person's name, and replaces an in: channel" do
    query = Message::SearchQuery.new(%(in:general in:@"Ana L" notes))
    assert_equal [ "notes", nil, "Ana L" ], [ query.text, query.channel_name, query.dm_member_prefix ]
    assert query.filtered?

    query = Message::SearchQuery.new("in:@ana in:#general")
    assert_equal [ "general", nil ], [ query.channel_name, query.dm_member_prefix ]
  end

  test "before: and after: take a YYYY-MM-DD date" do
    query = Message::SearchQuery.new("AFTER:2026-09-30 deploy before:2026-10-15")
    assert_equal [ "deploy", Date.new(2026, 10, 15), Date.new(2026, 9, 30) ], [ query.text, query.before, query.after ]
    assert Message::SearchQuery.new("before:2026-10-15").filtered?
  end

  test "a date that isn't one stays text" do
    query = Message::SearchQuery.new("before:2026-13-01 after:yesterday after:2026-2-3 before:")
    assert_equal "before:2026-13-01 after:yesterday after:2026-2-3 before:", query.text
    assert_nil query.before
    assert_nil query.after
    assert_not query.filtered?
  end

  test "has:link, any case; other has: values stay text" do
    query = Message::SearchQuery.new("has:LINK deploy has:pizza")
    assert_equal [ "deploy has:pizza", true ], [ query.text, query.has_link ]
    assert query.filtered?
  end

  test "has:file and has:image, any case, combine with has:link and each other" do
    query = Message::SearchQuery.new("has:File deploy has:IMAGE has:link")
    assert_equal [ "deploy", true, true, true ], [ query.text, query.has_link, query.has_file, query.has_image ]
    assert query.filtered?

    query = Message::SearchQuery.new(%(has:"image" has:files))
    assert_equal [ "has:files", false, false, true ], [ query.text, query.has_link, query.has_file, query.has_image ]
  end

  test "an empty in:@ stays text" do
    query = Message::SearchQuery.new(%(in:@ in:"@ "))
    assert_equal %(in:@ in:"@ "), query.text
    assert_nil query.dm_member_prefix
  end

  test "on: takes a YYYY-MM-DD date; a bad one stays text" do
    query = Message::SearchQuery.new("ON:2026-12-01 deploy")
    assert_equal [ "deploy", Date.new(2026, 12, 1) ], [ query.text, query.on ]
    assert query.filtered?

    query = Message::SearchQuery.new("on:2026-02-30 on:today on:2026-12 on:")
    assert_equal "on:2026-02-30 on:today on:2026-12 on:", query.text
    assert_nil query.on
    assert_not query.filtered?
  end

  test "during: takes a month or a year, as typed, and covers its days" do
    query = Message::SearchQuery.new("During:2026-02 deploy")
    assert_equal [ "deploy", "2026-02" ], [ query.text, query.during ]
    assert_equal Date.new(2026, 2, 1)..Date.new(2026, 2, 28), query.during_dates
    assert query.filtered?

    query = Message::SearchQuery.new(%(during:"2024"))
    assert_equal "2024", query.during
    assert_equal Date.new(2024, 1, 1)..Date.new(2024, 12, 31), query.during_dates

    assert_nil Message::SearchQuery.new("deploy").during_dates
  end

  test "a during: that isn't a month or a year stays text" do
    query = Message::SearchQuery.new("during:2026-13 during:2026-00 during:26 during:2026-12-01 during:soon during:")
    assert_equal "during:2026-13 during:2026-00 during:26 during:2026-12-01 during:soon during:", query.text
    assert_nil query.during
    assert_not query.filtered?
  end

  test "on: and during: are separate filters, each keeping its last" do
    query = Message::SearchQuery.new("on:2026-01-01 during:2025 on:2026-12-01 during:2026-12")
    assert_equal [ "", Date.new(2026, 12, 1), "2026-12" ], [ query.text, query.on, query.during ]
  end

  test "is:thread, any case; other is: values stay text" do
    query = Message::SearchQuery.new("is:THREAD deploy is:pinned is:")
    assert_equal [ "deploy is:pinned is:", true ], [ query.text, query.is_thread ]
    assert query.filtered?
    assert_not Message::SearchQuery.new("is:dm").filtered?
  end

  test "has:pin and has:reaction, any case, combine with the other has: values" do
    query = Message::SearchQuery.new(%(has:PIN deploy has:"reaction" has:link))
    assert_equal [ "deploy", true, true, true ], [ query.text, query.has_pin, query.has_reaction, query.has_link ]
    assert query.filtered?

    query = Message::SearchQuery.new("has:pins has:reactions has:emoji")
    assert_equal [ "has:pins has:reactions has:emoji", false, false ], [ query.text, query.has_pin, query.has_reaction ]
    assert_not query.filtered?
  end

  test "to_h lists every filter" do
    assert_equal({ text: "x", channel_name: nil, dm_member_prefix: nil, author_prefix: nil, before: nil, after: nil,
                   on: Date.new(2026, 12, 1), during: "2026", is_thread: true, has_link: false, has_file: false,
                   has_image: false, has_pin: true, has_reaction: true },
                 Message::SearchQuery.new("on:2026-12-01 during:2026 is:thread has:pin has:reaction x").to_h)
  end

  # CodeQL rb/polynomial-redos flags TOKEN. Its lookarounds are one
  # character and every group ends at the next space or quote, so the scan is
  # linear: 100,000 characters (500 times the API's cap) take ~25 ms. Quadratic
  # backtracking would take minutes here, hence the loose bound.
  test "adversarial queries parse in linear time" do
    [ "in:" * 20_000, "during:" * 20_000, " is:a" * 20_000, %(in:") * 20_000, " in:a" * 20_000, %(in:" ) * 20_000, %(in:#") * 20_000 ].each do |raw|
      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      Message::SearchQuery.new(raw)
      elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
      assert_operator elapsed, :<, 1, "#{raw.first(10).inspect}… took #{elapsed.round(2)} s"
    end
  end
end
