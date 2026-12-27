/* VOM environment switch: test hosts use the isolated test Supabase project,
   every other host uses production. Publishable keys are safe to ship. */
(function () {
  var host = (window.location.hostname || "").toLowerCase();
  var path = (window.location.pathname || "").toLowerCase();
  var isTest =
    host === "" ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    (host.endsWith(".github.io") && !path.startsWith("/vom-shop-live/")) ||
    (host.endsWith(".vercel.app") &&
      (host.includes("preview") || host.startsWith("vitamin-order-manager-shop-preview")));
  window.VOM_CONFIG = {
    environment: isTest ? "test" : "production",
    isTest: isTest,
    supabaseUrl: isTest
      ? "https://ocfktmzyriqbgckhnnji.supabase.co"
      : "https://sygxbenfjjpwubilncat.supabase.co",
    supabaseAnonKey: isTest
      ? "sb_publishable_7hcsXD7WJU2ayhWlfPZF6g_4pqP2NEi"
      : "sb_publishable_cuVQInV7fWiUVhfbOlTXlg_I4Z6ltmb"
  };
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-vom-test-banner]").forEach(function (el) {
      el.hidden = !isTest;
    });
  });
})();
