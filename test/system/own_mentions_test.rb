require "application_system_test_case"

# A mention of the viewer (@them, @channel, a group they're in) is Slack's
# highlighted chip; a mention of someone else stays plain (PCORE-916).
class OwnMentionsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @sender = @user = create_user("own-mentions-sender@example.com", "Cal Sender")
    @organization = create_organization("Own Mentions Org")
    @ada = create_user("own-mentions-ada@example.com", "Ada Viewer")
    @bea = create_user("own-mentions-bea@example.com", "Bea Viewer")
    [ @ada, @bea ].each { |user| OrganizationMembership.create!(user: user, organization: @organization, role: "member") }
    @channel = create_channel("launch")
    [ @sender, @ada, @bea ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    group = UserGroup.create!(organization: @organization, handle: "design", name: "Design")
    UserGroupMembership.create!(user_group: group, user: @ada)

    MessageCreationService.create(
      params: { content: "<div>#{chip('Ada Viewer')} #{chip('Bea Viewer')} @channel @design ready?</div>" },
      user: @sender, channel: @channel, organization: @organization
    )
  end

  test "each viewer sees their own mentions highlighted" do
    see_highlighted(@ada, mine: [ "@Ada Viewer", "@channel", "@design" ], plain: [ "@Bea Viewer" ])
    using_session(:bea) do
      see_highlighted(@bea, mine: [ "@Bea Viewer", "@channel" ], plain: [ "@Ada Viewer", "@design" ])
    end
  end

  private

  def chip(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">@#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end

  def see_highlighted(user, mine:, plain:)
    log_in_as(user)
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") do
      mine.each { |text| assert_selector "span.mention.mention--me", exact_text: text }
      plain.each do |text|
        assert_selector "span.mention", exact_text: text
        assert_no_selector "span.mention.mention--me", exact_text: text
      end
      # Slack's yellow, not the plum of other people's chips
      color = page.evaluate_script(
        "getComputedStyle(document.querySelector('#messages span.mention.mention--me')).backgroundColor"
      )
      assert_no_match(/\A(rgba\(0, 0, 0, 0\)|transparent)\z/, color)
      refute_equal color, page.evaluate_script(
        "getComputedStyle(document.querySelector('#messages span.mention:not(.mention--me)')).backgroundColor"
      )
    end
  end
end
