require "test_helper"

# The pages that list channels or people cost the same number of queries
# however many people the organization has, and load no record per person
# they don't show (PCORE-473). At 1000 people, whole-channel preloads of
# users and memberships cost more than the queries did, and a join made
# SQLite read every message of the Unreads page's channels.
class OrgSizeListsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("org-size-me@example.com", "Org Size Me")
    @organization = create_organization("Org Size Org")
    @other_organization = Organization.create!(name: "Org Size Elsewhere")
    @created_objects << @other_organization
    @room = create_channel("org-size-room")
    @user.ensure_membership_in(@room)
    @people = 0
    add_people(2)
    # One unread in the room, so the Unreads page has a group
    Message.create!(user: User.find_by!(email: "org-size-1@example.com"), channel: @room, content: "<div>Hello</div>")
    log_in_as @user
  end

  # +count+ more people in the organization, in the room and General, each
  # also in another organization
  def add_people(count)
    count.times do
      @people += 1
      person = create_user("org-size-#{@people}@example.com", "Person #{format('%02d', @people)}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      OrganizationMembership.create!(user: person, organization: @other_organization, role: "member")
      person.ensure_membership_in(@room)
      person.ensure_membership_in(@organization.channels.find_by!(name: "General"))
    end
  end

  # Every query of one GET, cache hits included (a cached repeat still
  # means a loop), and the records it instantiated, by class
  def cost_of(path)
    queries = []
    records = Hash.new(0)
    on_sql = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?(%w[SCHEMA TRANSACTION]) }
    on_record = ->(*, payload) { records[payload[:class_name]] += payload[:record_count] }
    ActiveSupport::Notifications.subscribed(on_sql, "sql.active_record") do
      ActiveSupport::Notifications.subscribed(on_record, "instantiation.active_record") do
        get path, as: :json
      end
    end
    assert_response :success
    { queries: queries, records: records }
  end

  def paths
    {
      unreads: "/api/v1/unreads",
      sidebar: "/api/v1/channels",
      channel: "/api/v1/channels/#{@room.id}",
      members: "/api/v1/channels/#{@room.id}/members",
      mention_suggestions: "/api/v1/channels/#{@room.id}/members?include_addable=true",
      member_page: "/api/v1/channels/#{@room.id}/members?limit=2",
      dm_picker: "/api/v1/channels/dm_members?include_bots=true",
      org_members: "/api/v1/organizations/#{@organization.id}/members"
    }
  end

  test "the query count of each list does not grow with the organization" do
    few = paths.transform_values { |path| cost_of(path)[:queries].size }
    add_people(5)
    many = paths.transform_values { |path| cost_of(path)[:queries].size }

    assert_equal few, many
    # Pinned so that a new query on these pages is a decision, not a drift.
    # channel: +1 for the creator shown in the channel intro (PCORE-529),
    # +1 for can_remove_members (PCORE-532), +1 for member_count in the channel
    # details (PCORE-725), -7 for its messages page, now opt-in (PCORE-738),
    # +1 for can_set_join_leave_messages (PCORE-825), +1 for can_make_private
    # (PCORE-828), +3 for channel managers: their ids, "Managed by" and the
    # role behind can_set_posting_restriction and can_edit_managers
    # (PCORE-980). members, mention_suggestions and member_page: +1 for
    # each member's manager flag (PCORE-980).
    # unreads: +2 for the badges sent with the list, the memberships and their
    # mentions (PCORE-605). members, mention_suggestions, member_page and\n    # dm_picker: +1 for the photos beside the names (PCORE-763)
    assert_equal({ unreads: 10, sidebar: 7, channel: 19, members: 12, mention_suggestions: 14,
                   member_page: 12, dm_picker: 10, org_members: 14 }, many)
  end

  test "pages that show no one load no person's records" do
    few = paths.except(:org_members).transform_values { |path| cost_of(path)[:records] }
    add_people(5)
    many = paths.except(:org_members).transform_values { |path| cost_of(path)[:records] }

    many.each do |page, records|
      %w[User ChannelMembership OrganizationMembership].each do |model|
        assert_equal few[page][model], records[model], "#{page} loads #{model} records per person"
      end
    end
  end

  test "the organization's member list loads its own memberships, not each person's" do
    add_people(3)
    records = cost_of(paths[:org_members])[:records]
    members = @organization.organization_memberships.count

    assert_equal members, response.parsed_body["members"].size
    # This organization's, plus the viewer's own owner check
    assert_operator records["OrganizationMembership"], :<=, members + 3
  end

  test "the Unreads messages query reads the read points as values, with no join" do
    sql = cost_of(paths[:unreads])[:queries].grep(/unread_rank/)

    assert_equal 1, sql.size
    assert_no_match(/JOIN\s+"?channel_memberships/i, sql.first)
    assert_match(/messages\.channel_id = #{@room.id}/, sql.first)
  end

  test "the channel's members page through with limit and cursor, in name order" do
    names = []
    cursor = nil
    pages = 0
    loop do
      get "/api/v1/channels/#{@room.id}/members", params: { limit: 1, cursor: cursor }.compact, as: :json
      assert_response :success
      body = response.parsed_body
      assert_operator body["members"].size, :<=, 1
      names.concat(body["members"].map { |member| member["name"] })
      pages += 1
      cursor = body["next_cursor"]
      break unless cursor
    end

    assert_equal [ "Person 01", "Person 02" ], names
    assert_equal 2, pages
    # Without limit, the whole list as before
    get "/api/v1/channels/#{@room.id}/members", as: :json
    assert_equal names, response.parsed_body.map { |member| member["name"] }
  end

  test "people with the same name page by id" do
    twins = 2.times.map do |i|
      person = create_user("org-size-twin-#{i}@example.com", "Person 01")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      person.ensure_membership_in(@room)
      person
    end
    ids = []
    cursor = nil
    loop do
      get "/api/v1/channels/#{@room.id}/members", params: { limit: 2, cursor: cursor }.compact, as: :json
      ids.concat(response.parsed_body["members"].map { |member| member["id"] })
      break unless (cursor = response.parsed_body["next_cursor"])
    end

    first = User.find_by!(email: "org-size-1@example.com")
    second = User.find_by!(email: "org-size-2@example.com")
    assert_equal [ first.id, *twins.map(&:id) ].sort + [ second.id ], ids
  end

  test "a bad limit or cursor is a 400" do
    [ { limit: 0 }, { limit: 1001 }, { limit: "ten" }, { limit: 2, cursor: "not-a-cursor" },
      { limit: 2, cursor: Base64.urlsafe_encode64("[1, 2]") } ].each do |params|
      get "/api/v1/channels/#{@room.id}/members", params: params, as: :json
      assert_response :bad_request, params.inspect
    end
  end
end
