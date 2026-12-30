require "application_system_test_case"

# On a 360px phone a long author name used to squeeze the message time into
# a narrow column, "today at / 12:19 PM" on two lines. The name now ends in
# "…" and the time stays whole on one line, as in Slack (PCORE-795).
class MessageHeaderPhoneTest < ApplicationSystemTestCase
  LONG_NAME = "Maximiliana Wolfeschlegelsteinhausen-Bergerdorff".freeze

  def setup
    @created_objects = []
    @olive = @user = create_user("header-olive@example.com", "Olive Owner")
    @maxi = create_user("header-maxi@example.com", LONG_NAME)
    @organization = create_organization("Header Org")
    OrganizationMembership.create!(user: @maxi, organization: @organization, role: "member")
    @channel = Channel.create!(name: "header-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @maxi ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @maxi, channel: @channel, content: "<div>Hello from Maxi</div>")
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "on a 360px phone a long author name is cut short and the time stays on one line" do
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 800, deviceScaleFactor: 2, mobile: true)
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Maxi"
    # Measured once the phone's channel pane has slid in
    assert_selector "main", style: { transform: "none" }

    header = header_metrics
    assert_equal "nowrap", header["timeWhiteSpace"]
    # One line of text-xs is 16px; two lines were 32px
    assert_operator header["timeHeight"], :<, 20, header.inspect
    assert_operator header["timeRight"], :<=, 360, header.inspect
    # The name is cut with an ellipsis rather than wrapping
    assert_equal "ellipsis", header["nameTextOverflow"]
    assert_operator header["nameScrollWidth"], :>, header["nameClientWidth"], header.inspect
    assert_operator header["nameHeight"], :<, 25, header.inspect
  end

  test "on a computer the header is unchanged: the name is not cut and the time may wrap" do
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Maxi"

    header = header_metrics
    assert_equal "normal", header["timeWhiteSpace"]
    assert_equal "clip", header["nameTextOverflow"]
    assert_equal header["nameScrollWidth"], header["nameClientWidth"]
  end

  private

  def header_metrics
    page.evaluate_script(<<~JS)
      (() => {
        const article = document.querySelector("article[data-message-id]");
        const name = article.querySelector("button[data-author-name]");
        const time = article.querySelector("[data-message-time]");
        const nameStyle = getComputedStyle(name);
        const timeRect = time.getBoundingClientRect();
        return {
          nameTextOverflow: nameStyle.textOverflow,
          nameScrollWidth: name.scrollWidth,
          nameClientWidth: name.clientWidth,
          nameHeight: name.getBoundingClientRect().height,
          timeWhiteSpace: getComputedStyle(time).whiteSpace,
          timeHeight: timeRect.height,
          timeRight: timeRect.right,
        };
      })()
    JS
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
