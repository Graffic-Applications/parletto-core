require "application_system_test_case"

# Message unfurls (PCORE-668): "Copy link" on a message, paste it in another
# channel and send, and the quoted message shows under it. Someone who can't
# read the linked message's channel sees only the link.
class MessageUnfurlSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label='Message #unfurl-lobby']".freeze

  def setup
    @created_objects = []
    @user = create_user("unfurl-sys-me@example.com", "Una Linker")
    @other = create_user("unfurl-sys-other@example.com", "Otto Outside")
    @organization = create_organization("Unfurl System Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @secret = Channel.create!(name: "unfurl-secret", kind: :private_channel, organization: @organization, created_by: @user)
    @created_objects << @secret
    ChannelMembership.create!(user: @user, channel: @secret)
    @lobby = create_channel("unfurl-lobby")
    [ @user, @other ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @lobby) }
    @target = Message.create!(user: @user, channel: @secret, content: "<div>The plan<br>is on the board</div>")
    page.driver.browser.execute_cdp("Browser.resetPermissions")
  end

  def teardown
    page.driver.browser.execute_cdp("Browser.resetPermissions")
  end

  test "a pasted message link shows the quoted message, and only to who can read it" do
    page.driver.browser.execute_cdp("Browser.grantPermissions", permissions: %w[clipboardReadWrite clipboardSanitizedWrite])
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @secret)
    assert_selector "main", style: { transform: "none" }
    choose_message_action(find("#messages [data-message-id='#{@target.id}']"), "Copy link")
    assert_text "Link copied"
    link = page.evaluate_async_script("navigator.clipboard.readText().then(arguments[0])")
    assert_match %r{/organizations/#{@organization.id}/channels/#{@secret.id}\?message=#{@target.id}\z}, link

    visit organization_organization_channel_path(@organization, @lobby)
    assert_selector "main", style: { transform: "none" }
    composer = find(COMPOSER)
    composer.click
    composer.send_keys([ trix_modifier, "v" ])
    assert_equal link, page.evaluate_script("document.querySelector(#{COMPOSER.to_json}).editor.getDocument().toString().trim()")
    composer.send_keys(:enter)

    linking = nil
    wait_until { linking = @lobby.messages.order(:id).last if @lobby.messages.order(:id).last&.get_html_content&.include?(link) }
    within("#messages [data-message-id='#{linking.id}']") do
      card = find("[data-testid='message-unfurl']")
      assert_text "Una Linker"
      within(card) do
        assert_text "Una Linker"
        assert_text "in #unfurl-secret"
        assert_text "The plan"
        assert_text "is on the board"
      end
      card.click
    end
    assert_current_path organization_organization_channel_path(@organization, @secret, message: @target.id)
    assert_selector "#messages [data-message-id='#{@target.id}']"

    # Someone outside the private channel gets the link and nothing more
    using_session(:outsider) do
      log_in_as(@other)
      visit organization_organization_channel_path(@organization, @lobby)
      within("#messages [data-message-id='#{linking.id}']") do
        assert_text link
        assert_no_selector "[data-testid='message-unfurl']"
        assert_no_text "The plan"
      end
    end
  end

  private

  # Paste is Cmd+V on macOS and Ctrl+V elsewhere
  def trix_modifier
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end

  def wait_until(timeout: Capybara.default_max_wait_time)
    deadline = Time.current + timeout
    until yield
      raise "timed out" if Time.current > deadline

      sleep 0.05
    end
  end
end
