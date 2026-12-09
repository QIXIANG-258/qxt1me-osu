/* First-paint theme & language sync (external script to stay 100% strict CSP compliant). */
(function () {
  try {
    var root = document.documentElement;
    var theme = localStorage.getItem("qx_osu_theme");
    if (theme === "light" || theme === "dark") {
      root.setAttribute("data-theme", theme);
    }
    var lang = localStorage.getItem("qx_osu_lang");
    if (lang === "en") {
      root.setAttribute("lang", "en");
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && root.getAttribute("data-theme") === "light") {
      meta.setAttribute("content", "#f0eeea");
    }
  } catch (_) {}
})();
