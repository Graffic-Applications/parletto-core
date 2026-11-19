require "application_system_test_case"

# Typing right after opening a channel and switching channels mid-typing
# send no TypingChannel command the server has no subscription for
# (PCORE-519). The server runs a connection's commands on a thread pool, so
# a `typing` sent before the subscribe was confirmed, a `stop` sent next to an
# unsubscribe, or an unsubscribe of a subscription still being set up, each
# logged "Unable to find subscription" with a backtrace.
class TypingChannelSwitchTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  SLOW_SUBSCRIBE = 1.second

  # While on, holds each TypingChannel subscribe up before the server
  # registers it, as a busy worker would, so the page's later commands get
  # there first; records the actions performed and every command that finds
  # no subscription.
  module Probe
    mattr_accessor :on, default: false
    mattr_accessor :missing, default: Concurrent::Array.new
    mattr_accessor :performed, default: Concurrent::Array.new

    def self.typing?(data) = on && data["identifier"].to_s.include?("TypingChannel")

    def add(data)
      sleep SLOW_SUBSCRIBE if Probe.typing?(data)
      super
    end

    def perform_action(data)
      Probe.performed << JSON.parse(data["data"])["action"] if Probe.typing?(data)
      super
    end

    private

    def find(data)
      super
    rescue RuntimeError
      Probe.missing << [ data["command"], data["data"] ].compact.join(" ") if Probe.typing?(data)
      raise
    end
  end
  ActionCable::Connection::Subscriptions.prepend(Probe)

  def setup
    @created_objects = []
    @user = create_user("typing-switch@example.com", "Typing Switch")
    @organization = create_organization("Typing Switch Org")
    @channels = %w[east-room west-room].map do |name|
      create_channel(name).tap { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    end
    log_in_as(@user)
    Probe.missing.clear
    Probe.performed.clear
    Probe.on = true
  end

  def teardown
    Probe.on = false
    super
  end

  def channel_link(channel)
    find("nav[aria-label='Channels and direct messages']")
      .find("a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  test "typing and switching channels before the subscription is confirmed" do
    visit organization_organization_channel_path(@organization, @channels[0])
    assert_selector "main", style: { transform: "none" }

    # Type while the east-room subscribe is still held up, then switch away
    # mid-typing and type in west-room straight away too
    find(COMPOSER).click
    find(COMPOSER).send_keys("east")
    channel_link(@channels[1]).click
    assert_current_path organization_organization_channel_path(@organization, @channels[1])
    find(COMPOSER).click
    find(COMPOSER).send_keys("west")

    # Once west-room is confirmed, typing there pings
    sleep SLOW_SUBSCRIBE * 2
    find(COMPOSER).send_keys(" again")
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    until Probe.performed.include?("typing")
      flunk "west-room never pinged" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
    end

    # And switching back mid-typing leaves no stray stop behind either
    channel_link(@channels[0]).click
    assert_current_path organization_organization_channel_path(@organization, @channels[0])
    sleep SLOW_SUBSCRIBE * 2

    assert_empty Probe.missing
  end
end
