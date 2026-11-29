/* Dark and light themes. Put <script src="theme.js"></script> in the <head> so the theme applies before
   the page is drawn, and give any button the id "theme" to make it the switch (a child with the class
   "theme-label" gets the text; otherwise the button's own text is replaced).
   No saved choice: follow the device setting (prefers-color-scheme), and keep following it if it changes.
   A choice made with the switch is kept in this browser only. */
(function () {
  "use strict";
  var KEY = "theme";
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function saved() { try { return window.localStorage.getItem(KEY); } catch (e) { return null; } }
  function device() { return media && media.matches ? "dark" : "light"; }
  function current() { var s = saved(); return s === "dark" || s === "light" ? s : device(); }
  function apply(t) {
    root.setAttribute("data-theme", t);
    var b = document.getElementById("theme");
    if (!b) return;
    var label = b.querySelector(".theme-label") || b;
    label.textContent = t === "dark" ? "Light" : "Dark";
    b.setAttribute("aria-label", "Switch to the " + (t === "dark" ? "light" : "dark") + " theme");
  }
  apply(current());
  if (media) {
    var follow = function () { if (!saved()) apply(device()); };
    if (media.addEventListener) media.addEventListener("change", follow); else if (media.addListener) media.addListener(follow);
  }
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
