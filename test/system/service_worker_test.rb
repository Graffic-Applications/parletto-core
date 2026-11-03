require "application_system_test_case"

# PCORE-285: the Web Push service worker is served from the origin root with
# no-cache and a JavaScript content type, so Chrome registers it for the
# whole app. localhost counts as a secure context, so registering works here.
class ServiceWorkerTest < ApplicationSystemTestCase
  test "the service worker is served with no-cache and registers for the whole app" do
    visit "/robots.txt"

    result = page.evaluate_async_script(<<~JS)
      const done = arguments[0];
      (async () => {
        const response = await fetch("/service-worker.js", { cache: "no-store" });
        const registration = await navigator.serviceWorker.register("/service-worker.js");
        const scope = registration.scope;
        await registration.unregister();
        return {
          status: response.status,
          cacheControl: response.headers.get("cache-control"),
          contentType: response.headers.get("content-type"),
          scope: scope,
        };
      })().then(done, (error) => done({ error: String(error) }));
    JS

    assert_nil result["error"]
    assert_equal 200, result["status"]
    assert_equal "no-cache", result["cacheControl"]
    assert_match %r{\Atext/javascript}, result["contentType"]
    assert_equal "#{page.server_url}/", result["scope"]
  end
end
