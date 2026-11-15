// The bundled pages of the native shell. They only pick the server; the app
// itself is whatever that server serves. Commands go to the native
// ParlettoServer plugin as parletto-shell:// navigations, which work on every
// page, including the Android error page, where the Capacitor bridge is not
// injected (it is only injected into the server's origin).
var ParlettoShell = (function () {
  function command(name, params) {
    var query = params ? "?" + new URLSearchParams(params).toString() : "";
    window.location.href = "parletto-shell://" + name + query;
  }

  // "chat.example.com" -> "https://chat.example.com". Keeps the origin only:
  // Parletto is served from the root of its host.
  function normalize(input) {
    var value = (input || "").trim();
    if (!value) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = "https://" + value;
    try {
      var url = new URL(value);
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (!url.hostname || (url.hostname.indexOf(".") === -1 && url.hostname !== "localhost")) return null;
      return url.origin;
    } catch (e) {
      return null;
    }
  }

  function prefill(input) {
    var cap = window.Capacitor;
    if (!cap || !cap.nativePromise) return;
    cap.nativePromise("ParlettoServer", "get", {}).then(function (result) {
      if (!input.value) input.value = result.url || result.defaultUrl || "";
    }).catch(function () {});
  }

  return {
    normalize: normalize,
    prefill: prefill,
    connect: function (url) { command("connect", { url: url }); },
  };
})();
