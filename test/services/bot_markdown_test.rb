require "test_helper"

class BotMarkdownTest < ActiveSupport::TestCase
  def html(markdown)
    BotMarkdown.to_html(markdown)
  end

  test "headings at any level become Trix's heading, paragraphs divs with line breaks" do
    assert_equal "<h1>Plan</h1><h1>Later</h1><div>One<br>two</div><div>Three</div>",
      html("# Plan\n### Later ###\n\nOne\ntwo\n\nThree\n")
  end

  test "bullet and numbered lists, with wrapped items" do
    assert_equal "<ul><li>QA</li><li>Docs and more</li></ul><ol><li>First</li><li>Second</li></ol>",
      html("- QA\n* Docs\n  and more\n\n1. First\n2) Second")
  end

  test "bold, italic, strike, code and links" do
    assert_equal %(<div><strong>bold</strong> <strong>b2</strong> <em>it</em> <em>i2</em> <del>gone</del> <code>a*b*c</code> ) +
      %(<a href="https://example.com/a?b=1&amp;c=2">the <strong>site</strong></a></div>),
      html("**bold** __b2__ *it* _i2_ ~~gone~~ `a*b*c` [the **site**](https://example.com/a?b=1&c=2)")
  end

  test "snake_case and lone asterisks stay text" do
    assert_equal "<div>run_the_job with 2 * 3 * 4</div>", html("run_the_job with 2 * 3 * 4")
  end

  test "fenced code and quotes" do
    assert_equal "<pre>def x\n  &lt;b&gt;\nend</pre><blockquote>Said <em>this</em><br>and that</blockquote>",
      html("```ruby\ndef x\n  <b>\nend\n```\n> Said *this*\n> and that")
  end

  test "HTML is text and only http(s) and mailto links are links" do
    assert_equal "<div>&lt;script&gt;alert(1)&lt;/script&gt; [x](javascript:alert(1)) <a href=\"mailto:a@b.c\">mail</a></div>",
      html("<script>alert(1)</script> [x](javascript:alert(1)) [mail](mailto:a@b.c)")
  end

  test "unmatched delimiters stay text, in linear time" do
    assert_equal "<div>[a](b c) *open `tick ~~strike [x](</div>", html("[a](b c) *open `tick ~~strike [x](")
    assert_equal "<div>#hashtag</div><h1>C# notes</h1><h1></h1>", html("#hashtag\n# C# notes ##\n#")
    long = ("[" * 50_000) + "](x" + (" *_`" * 50_000)
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    html(long)
    assert_operator Process.clock_gettime(Process::CLOCK_MONOTONIC) - started, :<, 2
  end

  test "blank, rules and CRLF" do
    assert_equal "", html("")
    assert_equal "<div>a</div><div>b</div>", html("a\r\n\r\n---\r\nb")
  end
end
