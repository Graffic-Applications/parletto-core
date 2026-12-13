require "test_helper"

class ContentReportTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("content-report-owner@example.com", "Olive Owner")
    @organization = create_organization("Content Report Org")
    @me = member("content-report-me@example.com", "Mia Me")
    @pest = member("content-report-pest@example.com", "Pat Pest")
    @room = create_channel("content-report-room")
    @message = Message.create!(user: @pest, channel: @room, content: "<div>Nasty</div>")
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    user
  end

  def build(**attributes)
    ContentReport.new(organization: @organization, reporter: @me, reported_user: @pest, **attributes)
  end

  test "a reported message must be the reported person's, in the organization" do
    assert build(message: @message).valid?
    assert_not build(message: @message, reported_user: @me).valid?

    other = Organization.create!(name: "Content Report Other")
    @created_objects << other
    assert_not build(organization: other, message: @message).valid?
  end

  test "the reason is stripped, optional and at most 1000 characters" do
    assert_nil build(reason: "   ").tap(&:validate).reason
    assert_equal "Spam", build(reason: " Spam ").reason
    assert_not build(reason: "x" * 1001).valid?
  end

  test "resolve! and reopen! record who resolved it" do
    report = build
    report.save!

    report.resolve!(by: @user)
    assert_equal [ "resolved", @user ], [ report.status, report.resolved_by ]
    assert report.resolved_at

    report.reopen!
    assert_equal [ "open", nil, nil ], [ report.status, report.resolved_by, report.resolved_at ]
  end

  test "a message destroyed with its channel leaves the report without it" do
    report = build(message: @message)
    report.save!

    @room.destroy!

    assert_nil report.reload.message
  end

  test "destroying the organization deletes its reports" do
    build(message: @message).save!

    @organization.destroy!

    assert_equal 0, ContentReport.count
  end
end
