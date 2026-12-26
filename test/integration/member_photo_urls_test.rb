require "test_helper"

# The member lists carry each person's photo, so the @-mention suggestions
# show it beside the name (PCORE-763)
class MemberPhotoUrlsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("member-photos-owner@example.com", "Olive Owner")
    @organization = create_organization("Member Photos Org")
    @pictured = create_user("member-photos-pictured@example.com", "Pia Pictured")
    @plain = create_user("member-photos-plain@example.com", "Paul Plain")
    @outsider = create_user("member-photos-outsider@example.com", "Otto Outsider")
    [ @pictured, @plain, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = create_channel("photos")
    [ @user, @pictured, @plain ].each { |user| user.ensure_membership_in(@channel) }

    [ @pictured, @outsider ].each do |user|
      user.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png",
                        key: "users/#{user.id}/photos/#{SecureRandom.hex(8)}")
    end
    log_in_as @user
  end

  def photo_url(user)
    PresignedUrlService.generate_for_user_photo(user: user.reload)[:url]
  end

  def photos_by_name
    response.parsed_body.to_h { |member| [ member["name"], member["photo_url"] ] }
  end

  test "the channel's members and the addable people come with their photos, or null" do
    get "/api/v1/channels/#{@channel.id}/members", params: { include_addable: "true" }, as: :json

    assert_response :success
    assert_equal({ "Paul Plain" => nil, "Pia Pictured" => photo_url(@pictured), "Otto Outsider" => photo_url(@outsider) },
                 photos_by_name)
  end

  test "the new-DM list comes with photos" do
    get "/api/v1/channels/dm_members", as: :json

    assert_response :success
    assert_equal photo_url(@pictured), photos_by_name["Pia Pictured"]
    assert_nil photos_by_name["Paul Plain"]
  end

  test "a page of members comes with photos" do
    get "/api/v1/channels/#{@channel.id}/members", params: { limit: 10 }, as: :json

    assert_response :success
    photos = response.parsed_body["members"].to_h { |member| [ member["name"], member["photo_url"] ] }
    assert_equal({ "Paul Plain" => nil, "Pia Pictured" => photo_url(@pictured) }, photos)
  end
end
