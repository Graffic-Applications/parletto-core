require "application_system_test_case"

# Reduce motion (PCORE-728): the device's prefers-reduced-motion, or Reduce
# motion in Settings → Appearance (kept on the device), puts
# data-reduced-motion on <html>. Under it CSS transitions take no time,
# toasts don't animate, and the phone slide-ins (framer-motion) stay at
# transform: none, as the click waits in other tests expect.
class ReducedMotionTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("reduced-motion@example.com", "Rhea Motion")
    create_organization("Reduced Motion Org")
  end

  test "Reduce motion in Settings stops transitions and toast animations, and survives a reload" do
    emulate_reduced_motion(false)
    log_in_as(@user)
    visit user_settings_appearance_path
    assert_checked_field "Match device"
    assert_selector "html:not([data-reduced-motion])"
    # The settings rail's rows fade their background on hover
    assert_equal "0.15s", transition_duration("a[data-sidebar-row]")

    choose "Reduce motion"
    assert_selector "html[data-reduced-motion]"
    assert_equal "0s", transition_duration("a[data-sidebar-row]")

    page.refresh
    assert_checked_field "Reduce motion"
    assert_selector "html[data-reduced-motion]"
    assert_equal "0s", transition_duration("a[data-sidebar-row]")

    visit user_settings_about_path
    # Save is disabled until something changes
    fill_in "Title", with: "Calm engineer"
    click_button "Save Changes"
    assert_selector "[data-sonner-toast]", text: "Profile updated successfully"
    assert_equal "0s", transition_duration("[data-sonner-toast]")
    assert_equal 0, evaluate_script(
      "document.querySelector('[data-sonner-toast]').getAnimations({ subtree: true }).length"
    )

    # Back to Match device: motion again
    visit user_settings_appearance_path
    choose "Match device"
    assert_selector "html:not([data-reduced-motion])"
    assert_equal "0.15s", transition_duration("a[data-sidebar-row]")
  ensure
    emulate_reduced_motion(nil)
  end

  test "on a phone the settings page slides in, unless the device reduces motion" do
    emulate_phone
    emulate_reduced_motion(false)
    log_in_as(@user)

    transforms = transforms_while_opening_appearance
    assert transforms.any? { |transform| transform.start_with?("matrix") },
      "expected the page to slide in, got #{transforms.uniq.inspect}"

    # The device's setting alone (Match device) is enough
    emulate_reduced_motion(true)
    transforms = transforms_while_opening_appearance
    assert_selector "html[data-reduced-motion]"
    assert_equal [ "none" ], transforms.uniq
    assert_checked_field "Match device"
    assert_text "(now reduced)"
  ensure
    emulate_reduced_motion(nil)
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
  end

  private

  def transition_duration(selector)
    evaluate_script("getComputedStyle(document.querySelector(#{selector.to_json})).transitionDuration")
  end

  # From the settings list, tap Appearance and record the content pane's
  # transform on every frame until it has settled
  def transforms_while_opening_appearance
    visit user_settings_path
    assert_link "Appearance"
    execute_script(<<~JS)
      window.__transforms = [];
      const record = () => {
        const main = document.querySelector("main");
        if (main) window.__transforms.push(getComputedStyle(main).transform);
        window.__recording = requestAnimationFrame(record);
      };
      record();
    JS
    click_link "Appearance"
    assert_text "Saved on this device only."
    sleep 0.5 # longer than the 300 ms slide
    evaluate_script("(cancelAnimationFrame(window.__recording), window.__transforms)")
  end

  def emulate_phone
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride",
                                    width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # The test Chrome is reused, so tests put the media back afterwards (nil)
  def emulate_reduced_motion(reduce)
    features = reduce.nil? ? [] : [ { name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" } ]
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: features)
  end
end
