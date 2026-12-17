require "application_system_test_case"

# The old organization's page asks for that organization while the user
# switches in the rail. Its answer arrives after the switch's, and used to
# send the pre-switch session cookie back, so a new tab opened the old
# organization again (PCORE-698).
class StaleRequestOrgSwitchSystemTest < ApplicationSystemTestCase
  # Holds the answer for one organization, as a slow network would
  module SlowShow
    mattr_accessor :organization_id, :seconds

    def show
      sleep SlowShow.seconds if params[:id].to_i == SlowShow.organization_id
      super
    end
  end
  Api::V1::OrganizationsController.prepend(SlowShow)

  def setup
    @created_objects = []
    @user = create_user("stale-switch-sys@example.com", "Stale Switcher")
    @org_a = create_organization("Alpha Stale")
    @org_b = create_organization("Beta Stale")
    @user.update_column(:last_organization_id, @org_a.id)
  end

  def teardown
    SlowShow.organization_id = nil
  end

  test "a slow request from the old organization doesn't undo a switch in the rail" do
    log_in_as(@user)
    visit organization_organization_root_path(@org_a)
    assert_selector "aside button[title='#{@org_b.name}']"

    # The old page's request, in flight across the switch
    SlowShow.organization_id = @org_a.id
    SlowShow.seconds = 2
    page.execute_script("fetch('/api/v1/organizations/#{@org_a.id}', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then((r) => { window.__staleStatus = r.status })")
    sleep 0.3
    find("aside button[title='#{@org_b.name}']").click
    assert_current_path %r{\A/organizations/#{@org_b.id}}
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 20
    until (status = page.evaluate_script("window.__staleStatus"))
      flunk "the slow request never answered" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
    assert_equal 200, status

    # What a new tab on / reads
    current = page.evaluate_async_script(<<~JS)
      fetch('/api/v1/organizations', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then((r) => r.json()).then((body) => arguments[0](body.current_organization_id))
    JS
    assert_equal @org_b.id, current
  end
end
