require "application_system_test_case"

# PCORE-125: a poll end to end in the browser. One member creates it from the
# composer, another votes and changes their vote while the creator watches the
# counts live, and once its duration runs out both see the final results.
class PollsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("olive-polls@example.com", "Olive Asker")
    @bruno = create_user("bruno-polls@example.com", "Bruno Voter")
    @organization = create_organization("Polls Org")
    @created_objects << OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = create_channel("lunch-polls")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @bruno, channel: @channel)
  end

  test "create a poll, vote, change the vote and see the final results after it closes" do
    using_session(:bruno) do
      log_in_as(@bruno)
      visit organization_organization_channel_path(@organization, @channel)
      find("trix-editor")
    end

    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)

    within(open_create_poll_dialog) do
      fill_in "Question", with: "Where should we eat?"
      fill_in "Option 1", with: "Pizza"
      fill_in "Option 2", with: "Sushi"
      click_button "Add option"
      fill_in "Option 3", with: "Tacos"
      select "15 minutes", from: "Closes after"
      click_button "Post poll"
    end
    assert_no_selector "[role='dialog']"

    within(poll_card) do
      assert_text "Where should we eat?"
      assert_text "0 votes · Pick one to vote · Closes"
    end

    using_session(:bruno) do
      within(poll_card) do
        assert_text "Where should we eat?"
        option_button("Sushi").click
        assert_selector "button[aria-pressed='true']", text: "Sushi"
        assert_option "Sushi", 1, 100
        assert_text "1 vote · Click another option to change your vote"
      end
    end

    # The creator's card updates live from the poll_update notification
    within(poll_card) do
      assert_option "Sushi", 1, 100
      assert_text "1 vote · Pick one to vote"
    end

    using_session(:bruno) do
      within(poll_card) do
        option_button("Tacos").click
        assert_selector "button[aria-pressed='true']", text: "Tacos"
        assert_no_selector "button[aria-pressed='true']", text: "Sushi"
        assert_option "Tacos", 1, 100
        assert_option "Sushi", 0, 0
        assert_text "1 vote ·"
      end
    end

    within(poll_card) do
      assert_option "Tacos", 1, 100
      assert_option "Sushi", 0, 0
    end

    poll = @channel.messages.joins(:poll).last.poll
    assert_equal "Tacos", poll.votes.sole.poll_option.text

    # Close it as the scheduled job would, once its 15 minutes are over
    travel 16.minutes do
      ClosePollsJob.perform_now(poll)
    end
    assert poll.reload.closed_at.present?

    [ :default, :bruno ].each do |session|
      using_session(session) do
        within(poll_card) do
          assert_text "Final results · 1 vote"
          assert_no_text "Closes"
          assert_selector "button:disabled", count: 3
          option_button("Tacos").assert_selector "[aria-label='Winner']"
          assert_selector "[aria-label='Winner']", count: 1
        end
        within("#messages") do
          assert_text "📊 Poll closed: Where should we eat?"
          assert_text "Result: Tacos with 1 of 1 vote (100%)."
        end
      end
    end
  end

  private

  # Clicks land where Selenium measured the button. On a full page load the
  # channel pane first slides in from the right (PCORE-192), so a click made
  # mid-slide hits the composer instead of "Create poll" and no dialog opens
  # (PCORE-186). Click once Trix has built its toolbar and the pane is at
  # rest, then wait for the dialog's own open animation before "Add option".
  def open_create_poll_dialog
    assert_selector "trix-toolbar"
    assert_selector "main", style: { transform: "none" }
    find("button[aria-label='Create poll']:not(:disabled)").click

    find("[role='dialog']", text: "Create a poll") do |dialog|
      dialog.evaluate_script("this.getAnimations().length").zero?
    end
  end

  def poll_card
    find("[data-testid='poll-card']")
  end

  def option_button(text)
    find("button", text: text)
  end

  def assert_option(text, votes, percent)
    assert_selector "button", text: /#{text}\s*#{votes} · #{percent}%/
  end
end
