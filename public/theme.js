/* Dark and light themes. Put <script src="theme.js"></script> in the <head> so the saved choice applies before
   the page is drawn, and give any button the id "theme" to make it the switch.
   No saved choice: light (macOS light theme, since 2026-11-26). The choice is kept in this browser only. */
(function () {
  "use strict";
  var KEY = "theme";
  var root = document.documentElement;
  function saved() { try { return window.localStorage.getItem(KEY); } catch (e) { return null; } }
  function device() { return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; }
  function current() { var s = saved(); return s === "dark" || s === "light" ? s : (root.getAttribute("data-default-theme") || "light"); }
  function apply(t) {
    root.setAttribute("data-theme", t);
    var b = document.getElementById("theme");
    if (b) { b.textContent = t === "dark" ? "Light" : "Dark"; b.setAttribute("aria-label", "Switch to the " + (t === "dark" ? "light" : "dark") + " theme"); }
  }
  apply(current());
  function bind() {
    apply(current());
    var b = document.getElementById("theme");
    if (!b) return;
    b.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      try { window.localStorage.setItem(KEY, next); } catch (e) { /* not stored: applies to this visit only */ }
      apply(next);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
})();
