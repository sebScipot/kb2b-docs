// docs.kb2b.app docs — analytics consent banner and PostHog loader.
// Mintlify loads every .js file of the repo on each page, after the page is interactive.
//
// Why our own script: Mintlify's PostHog integration only takes apiKey/apiHost/sessionRecording, always
// starts PostHog with its default cookie persistence and does not expose the instance, so a consent banner
// cannot control it. docs.json therefore has no `integrations.posthog`; this file loads PostHog itself and
// `integrations.cookies` ties Mintlify's own analytics to the same choice (see "Mintlify" below).
//
// Behaviour (same as the kb2b.app banner):
// - Before the visitor chooses nothing is sent to PostHog, and PostHog is not even loaded (no script download, no
//   request), as on kb2b.app. before_send also drops everything but the consent events, as a second gate.
// - "Accept" loads PostHog with `persistence: "localStorage+cookie"` (cookie on .kb2b.app, shared with kb2b.app),
//   sends `cookie_consent_given` and counts the page where the visitor accepted.
// - "Reject" loads PostHog in memory just to send one `cookie_consent_declined`
//   ({ $process_person_profile: false, reason: "click" }) and nothing after it.
// - The choice is kept in our strictly necessary cookie `kb2b-cookie-consent` on `.kb2b.app`, the cookie
//   kb2b.app uses, so one choice covers the site and its docs. PostHog's own cookie is
//   shared the same way: PostHog writes `ph_<token>_posthog` on .kb2b.app, the same project and token as kb2b.app.
//   This file reads and writes only the `Domain=.kb2b.app` cookie. kb2b.app wrote `kb2b-cookie-consent` host-only
//   (smtx/kb2b src/lib/consent/cookie-consent.ts), which docs.kb2b.app never receives; smtx/kb2b is switching it to
//   `Domain=.kb2b.app` and deleting its host-only copy (see the PR description). Merge that change before this PR,
//   otherwise a choice made on one side is not seen by the other.
// - Do Not Track / Global Privacy Control: nothing is sent to PostHog (no pageview, no consent event), there is
//   no banner, and PostHog is not even loaded.
// - before_send cuts `$current_url`, `$referrer`, `$pathname` and the other URL/referrer properties at "?" and
//   "#". The utm_* properties are separate properties that PostHog fills in before before_send, so they stay.
//
// Mintlify: docs.json has `integrations.cookies = { key: "kb2b_docs_analytics_consent", value: "accepted" }`. Mintlify then
// turns its own analytics (mintlify_anonymous_id in localStorage, mintlify_session_id in sessionStorage, the
// docs.content.view events sent to /_mintlify/api/v1/e) on only when that localStorage item has that value.
// We keep the item in step with the choice: written when the visitor has accepted (and no DNT/GPC), removed
// otherwise. Mintlify reads the item again on each page change, so after "Accept" its analytics starts with the
// next navigation or page load, and after a withdrawal we reload the page so that it stops at once.
(function () {
  if (window.__docsConsentLoaded) return;
  window.__docsConsentLoaded = true;

  var CONSENT_COOKIE = "kb2b-cookie-consent";
  var CONSENT_MAX_AGE = 60 * 60 * 24 * 182 /* 6 months, as on kb2b.app */; // seconds
  var COOKIE_DOMAIN_RE = /(^|\.)kb2b\.app$/;
  var COOKIE_DOMAIN = ".kb2b.app";
  var MIRROR_KEY = "kb2b_docs_analytics_consent";
  var TOKEN = "phc_uRUshwsSPHLH9rVj2YFpWbzB39q4vairAAQsD8TNdgJd";
  var SEND_BEFORE_CHOICE = false; // false: nothing leaves before the visitor accepts
  var DEFAULT_LANG = "es";
  var PRIVACY_URL = "https://kb2b.app/privacy?lang={lang}";
  var PREFS_HASH = "#cookie-preferences";

  // ---- Do Not Track / Global Privacy Control (same truthy values posthog-js uses) ----
  var ON = [true, "true", 1, "1", "yes"];
  function isOn(v) { return ON.indexOf(v) !== -1; }
  var nav = window.navigator || {};
  var privacySignal =
    isOn(nav.doNotTrack) || isOn(window.doNotTrack) || isOn(nav.msDoNotTrack) || isOn(nav.globalPrivacyControl);

  // ---- storage helpers (storage can throw when the browser blocks it) ----
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }

  // ---- our consent cookie ----
  function readConsent() {
    var m = document.cookie.match(new RegExp("(?:^|;\\s*)" + CONSENT_COOKIE + "=(accepted|rejected)(?:;|$)"));
    return m ? m[1] : null;
  }
  var cookieStuck = true; // false when the browser refused our cookie: then the choice only lives in this page
  function writeConsent(value) {
    var h = location.hostname;
    var domain = COOKIE_DOMAIN_RE.test(h) ? "; Domain=" + COOKIE_DOMAIN : "";
    var secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      CONSENT_COOKIE + "=" + value + "; Max-Age=" + CONSENT_MAX_AGE + "; Path=/; SameSite=Lax" + domain + secure;
    cookieStuck = readConsent() === value;
  }

  // ---- storage written by PostHog and by Mintlify's own analytics, to clear it after a withdrawal ----
  // PostHog: `ph_<token>_posthog` (cookie + localStorage) and, in sessionStorage, `ph_<token>_window_id`,
  // `…_primary_window_exists`, `…_session_registered_properties`.
  var PH_KEY = "ph_" + TOKEN + "_posthog";
  var PH_PREFIX = "ph_" + TOKEN;
  var MINT_KEYS = ["mintlify_anonymous_id", "mintlify_user_id", "mintlify_session_id"];
  function expireCookie(name, domain) {
    var base = name + "=; Max-Age=0; Path=/; SameSite=Lax" + (domain ? "; Domain=" + domain : "");
    document.cookie = base;
    // A cookie set over https carries Secure; on an http page the plain expiry above doesn't match it.
    document.cookie = base + "; Secure";
  }
  function clearAnalyticsStorage() {
    var parts = location.hostname.split(".");
    expireCookie(PH_KEY, "");
    for (var i = 0; i < parts.length - 1; i++) expireCookie(PH_KEY, "." + parts.slice(i).join("."));
    ["localStorage", "sessionStorage"].forEach(function (name) {
      try {
        var store = window[name];
        var drop = [];
        for (var j = 0; j < store.length; j++) {
          var k = store.key(j);
          if (k && (k.indexOf(PH_PREFIX) === 0 || MINT_KEYS.indexOf(k) !== -1)) drop.push(k);
        }
        drop.forEach(function (k) { store.removeItem(k); });
      } catch (e) {}
    });
  }

  // ---- URL cleaning before anything is sent ----
  function cut(v) { return v.split(/[?#]/)[0]; }
  function cleanProps(p) {
    if (!p || typeof p !== "object") return;
    for (var n in p) {
      if (!Object.prototype.hasOwnProperty.call(p, n)) continue;
      var v = p[n];
      if (v && typeof v === "object") {
        // PostHog keeps the initial referrer/URL as {r: referrer, u: url}.
        if (typeof v.r === "string") v.r = cut(v.r);
        if (typeof v.u === "string") v.u = cut(v.u);
      } else if (typeof v === "string" && (n === "$pathname" || /referrer$/.test(n) || /url$/.test(n))) {
        p[n] = cut(v);
      }
    }
  }

  var consent = readConsent();

  // After a rejection no event leaves except the single `cookie_consent_declined` that records the decision.
  // Before a choice, nothing is sent (kb2b.app does the same).
  var stopped = false;
  function beforeSend(e) {
    if (e) { cleanProps(e.properties); cleanProps(e.$set); cleanProps(e.$set_once); }
    if (!e) return e;
    var consentEvent = e.event === "cookie_consent_declined" || e.event === "cookie_consent_given";
    if (consentEvent) return e;
    // Only pageviews (and the page-leave that goes with them) and the consent events may leave: no $exception,
    // $web_vitals, heatmaps or autocapture, even if the project's remote config turns them on.
    if (e.event !== "$pageview" && e.event !== "$pageleave") return null;
    if (stopped) return null;
    if (!SEND_BEFORE_CHOICE && consent !== "accepted") return null;
    return e;
  }

  var started = false;
  function startPostHog(persistence) {
    if (started) return;
    started = true;
    !(function (t, e) {
      var o, n, p, r;
      e.__SV ||
        ((window.posthog = e),
        (e._i = []),
        (e.init = function (i, s, a) {
          function g(t, e) {
            var o = e.split(".");
            2 == o.length && ((t = t[o[0]]), (e = o[1])),
              (t[e] = function () {
                t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
              });
          }
          ((p = t.createElement("script")).type = "text/javascript"),
            (p.crossOrigin = "anonymous"),
            (p.async = !0),
            (p.src = s.api_host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js"),
            (r = t.getElementsByTagName("script")[0]).parentNode.insertBefore(p, r);
          var u = e;
          for (
            void 0 !== a ? (u = e[a] = []) : (a = "posthog"),
              u.people = u.people || [],
              u.toString = function (t) {
                var e = "posthog";
                return "posthog" !== a && (e += "." + a), t || (e += " (stub)"), e;
              },
              u.people.toString = function () {
                return u.toString(1) + ".people (stub)";
              },
              o =
                "init Ie Ts Ms capture Ee calculateEventProperties Os register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSurveysLoaded onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey canRenderSurveyAsync identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags getPersonProperties getGroups setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getSessionId getSessionReplayUrl alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loaded".split(
                  " ",
                ),
              n = 0;
            n < o.length;
            n++
          )
            g(u, o[n]);
          e._i.push([i, s, a]);
        }),
        (e.__SV = 1));
    })(document, window.posthog || []);
    window.posthog.init(TOKEN, {
      api_host: "https://eu.i.posthog.com",
      person_profiles: "identified_only",
      autocapture: false,
      // Pageviews are captured by hand (see pageview()): Mintlify swaps pages itself and announces it with the
      // `mintlify:navigate` event, which PostHog's history_change tracking does not see.
      capture_pageview: false,
      capture_pageleave: true,
      defaults: "2025-05-24",
      persistence: persistence,
      before_send: beforeSend,
      // Web vitals, heatmaps, dead clicks, exceptions, session recording and surveys can come from the project's
      // remote config (shared project); switched off here so that nothing but pageviews and the consent events leave.
      capture_performance: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      // No feature flags are used. Without this PostHog asks /flags on init and after every reset(), and that
      // request carries person properties ($initial_current_url...) that before_send never sees.
      advanced_disable_flags: true,
      capture_dead_clicks: false,
      disable_session_recording: true,
      disable_surveys: true,
    });
  }

  // Records a rejection once per decision: one `cookie_consent_declined` from memory (random distinct_id for
  // this page load only, no person profile), then nothing else. A visitor who withdraws an earlier "Accept"
  // is reset first, so the notice is not tied to the identifier (or the signed-in user, on a shared cookie)
  // PostHog had stored.
  function recordDecline(reason, wasAccepted) {
    stopped = true;
    if (!started) startPostHog("memory");
    else {
      if (wasAccepted) window.posthog.reset(true);
      window.posthog.set_config({ persistence: "memory" });
    }
    window.posthog.capture(
      "cookie_consent_declined",
      // $geoip_disable: PostHog doesn't compute the approximate location for this event.
      { $process_person_profile: false, $geoip_disable: true, reason: reason },
      { send_instantly: true },
    );
  }

  // One $pageview per page (the first load, then each `mintlify:navigate`). before_send decides if it leaves.
  var lastPageviewPath = null;
  function pageview() {
    if (!started || privacySignal) return;
    if (lastPageviewPath === location.pathname) return;
    lastPageviewPath = location.pathname;
    window.posthog.capture("$pageview");
  }

  // ---- Mintlify's own analytics follows the choice (see the header) ----
  function syncMintlify() {
    var want = consent === "accepted" && !privacySignal && cookieStuck;
    var has = lsGet(MIRROR_KEY) === "accepted";
    if (want && !has) lsSet(MIRROR_KEY, "accepted");
    if (!want && has) {
      lsDel(MIRROR_KEY);
      clearAnalyticsStorage();
      // Mintlify read the item when this page loaded: reload so that its analytics is off now. Wait until PostHog
      // has had the chance to send the consent notice, and clear again right before leaving (Mintlify may have
      // written its ids again in the meantime).
      var waited = 0;
      (function leave() {
        var ph = window.posthog;
        if (ph && !ph.__loaded && waited < 3000) { waited += 200; return setTimeout(leave, 200); }
        setTimeout(function () { clearAnalyticsStorage(); location.reload(); }, 700);
      })();
    }
  }

  if (privacySignal) {
    var hide = document.createElement("style");
    hide.textContent = "a[href$='#cookie-preferences']{display:none!important}";
    document.head.appendChild(hide);
    // Nothing is measured, nothing is sent. Remove whatever an earlier accepted choice left behind.
    clearAnalyticsStorage();
    syncMintlify();
  } else {
    // PostHog's cookie is shared with the main site on the parent domain. Before the choice PostHog runs in memory
    // and never writes it. After an explicit "Reject" (made here or on the main site) anything of it is deleted.
    if (consent === "rejected") clearAnalyticsStorage();
    syncMintlify();
    // Where nothing may be sent before the choice (SEND_BEFORE_CHOICE false), PostHog is not even loaded until the
    // visitor accepts: no script download and no request to PostHog. Rejected earlier: it is not loaded at all.
    if (consent === "accepted" || (consent === null && SEND_BEFORE_CHOICE)) {
      startPostHog(consent === "accepted" ? "localStorage+cookie" : "memory");
      pageview();
    } else if (consent === "rejected") stopped = true;
  }

  // ---- banner ----
  var TEXT = {
    en: {
      label: "Analytics cookies",
      body: "We use analytics from PostHog (EU) and Mintlify, the platform behind these docs, to see how they're used and improve them. Before you choose, we send nothing to PostHog or Mintlify. If you accept, PostHog and Mintlify store identifiers in your browser to recognise it across visits. If you reject, we only store your choice and send PostHog a notice that you rejected, without creating a profile of you.",
      privacy: "Privacy and cookies",
      accept: "Accept",
      reject: "Reject",
      prefs: "Cookie preferences",
      close: "Close",
      current: { accepted: "Your current choice: accepted.", rejected: "Your current choice: rejected.", none: "" },
    },
    es: {
      label: "Cookies de analítica",
      body: "Usamos analítica de PostHog (UE) y de Mintlify, la plataforma de esta documentación, para saber cómo se usa y mejorarla. Antes de que elijas, no enviamos nada a PostHog ni a Mintlify. Si aceptas, PostHog y Mintlify guardan identificadores en tu navegador para reconocerlo entre visitas. Si rechazas, solo guardamos tu elección y enviamos a PostHog un aviso de que rechazaste, sin crear un perfil tuyo.",
      privacy: "Privacidad y cookies",
      accept: "Aceptar",
      reject: "Rechazar",
      prefs: "Preferencias de cookies",
      close: "Cerrar",
      current: { accepted: "Tu elección actual: aceptado.", rejected: "Tu elección actual: rechazado.", none: "" },
    },
  };
  function lang() {
    var m = location.pathname.match(/^\/(es|en)(\/|$)/);
    if (m) return m[1];
    var l = (document.documentElement.getAttribute("lang") || DEFAULT_LANG).toLowerCase();
    return l.indexOf("es") === 0 ? "es" : l.indexOf("en") === 0 ? "en" : DEFAULT_LANG;
  }
  function privacyHref() { return PRIVACY_URL.replace("{lang}", lang()); }

  var CSS =
    ".cc-banner{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#ffffff;color:#18181b;border-top:1px solid #d4d4d8;font-family:inherit;font-size:15px;line-height:1.5;box-shadow:none}" +
    ".cc-banner[hidden]{display:none}" +
    ".cc-in{max-width:920px;margin:0 auto;padding:16px 24px;display:flex;gap:16px 24px;align-items:center;flex-wrap:wrap}" +
    ".cc-text{flex:1 1 420px;margin:0}" +
    ".cc-text a{color:inherit;text-underline-offset:3px;text-decoration:underline}" +
    ".cc-current{display:block;margin-top:4px;font-size:12px;opacity:.75}" +
    ".cc-actions{display:flex;gap:10px;flex-wrap:wrap}" +
    ".cc-btn{font:inherit;font-family:inherit;font-size:14px;line-height:1.2;padding:10px 18px;min-height:44px;border:1px solid #d4d4d8;border-radius:6px;background:#ffffff;color:#18181b;cursor:pointer;min-width:120px}" +
    ".cc-close{font:inherit;font-size:14px;min-height:44px;padding:0 8px;background:none;border:0;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}" +
    ".cc-btn:hover{background:#f4f4f5}" +
    ".cc-banner :focus-visible{outline:2px solid #3F8F62;outline-offset:2px}" +
    ".cc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
    "html.dark .cc-banner{background:#0b0f0d;color:#f4f4f5;border-top-color:#3f4743}" +
    "html.dark .cc-btn{background:#0b0f0d;color:#f4f4f5;border-color:#3f4743}" +
    "html.dark .cc-btn:hover{background:#1a211e}" +
    "html.dark .cc-banner :focus-visible{outline-color:#5BAC7E}" +
    ".cc-prefs-link{cursor:pointer}" +
    "@media (max-width:400px){.cc-in{padding-left:16px;padding-right:16px}}";

  var banner = null;
  var lastFocus = null;

  function buildBanner(fromPrefs, keepFocus) {
    var t = TEXT[lang()];
    if (!banner) {
      var style = document.createElement("style");
      style.setAttribute("data-cc", "");
      style.textContent = CSS;
      document.head.appendChild(style);
      banner = document.createElement("section");
      banner.className = "cc-banner";
      banner.setAttribute("role", "region");
      banner.setAttribute("aria-labelledby", "cc-title");
      document.body.insertBefore(banner, document.body.firstChild);
    }
    banner.setAttribute("lang", lang());
    var cur = fromPrefs ? t.current[consent || "none"] : "";
    // Accept and Reject are the same element with the same class: equal weight.
    banner.innerHTML =
      '<div class="cc-in"><h2 id="cc-title" class="cc-sr">' + t.label + "</h2>" +
      '<p class="cc-text">' + t.body + ' <a href="' + privacyHref() + '">' + t.privacy + "</a>" +
      (cur ? '<span class="cc-current">' + cur + "</span>" : "") + "</p>" +
      '<div class="cc-actions">' +
      '<button type="button" class="cc-btn" data-cc-choice="accepted">' + t["accept"] + "</button>" +
      '<button type="button" class="cc-btn" data-cc-choice="rejected">' + t["reject"] + "</button>" +
      (fromPrefs ? '<button type="button" class="cc-close" data-cc-close>' + t.close + "</button>" : "") +
      "</div></div>";
    banner.hidden = false;
    reserveSpace();
    if (fromPrefs && !keepFocus) {
      var first = banner.querySelector("button");
      if (first) first.focus();
    }
  }

  // Keep the end of the page reachable while the fixed banner is open (WCAG 2.2, 2.4.11).
  function reserveSpace() {
    var open = banner && !banner.hidden;
    document.body.style.paddingBottom = open ? banner.offsetHeight + "px" : "";
  }

  function hideBanner() {
    if (!banner) return;
    banner.hidden = true;
    reserveSpace();
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }

  function choose(value) {
    var previous = consent;
    consent = value;
    writeConsent(value);
    if (value === "accepted") {
      stopped = false;
      if (started) {
        // New distinct_id AND new $device_id first (reset(true); a plain reset() keeps the device id): what was
        // sent before the choice (in memory) is not linked to the later visits. cookie_consent_given below goes
        // out with the new ids.
        if (previous !== "accepted") window.posthog.reset(true);
        window.posthog.set_config({ persistence: "localStorage+cookie" });
      } else {
        // Nothing was in memory (PostHog was not loaded before the choice), so there is nothing to unlink. If
        // `ph_<token>_posthog` already exists on .kb2b.app (set earlier by kb2b.app, or by an earlier acceptance) it is kept
        // on purpose: the shared cookie is how the site and its docs recognise the same browser.
        startPostHog("localStorage+cookie");
      }
      if (previous !== "accepted") {
        window.posthog.capture("cookie_consent_given");
        // Count the page where the visitor accepted, unless it was already counted before the choice.
        if (!(SEND_BEFORE_CHOICE && previous === null)) { lastPageviewPath = null; pageview(); }
      }
      syncMintlify();
    } else if (previous !== "rejected") {
      recordDecline("click", previous === "accepted");
      clearAnalyticsStorage();
      syncMintlify();
    }
    hideBanner();
  }

  // The choice can change in another tab or on the main site (the cookie is shared): follow it, without
  // sending another consent event (the place where it was made already did).
  function recheck() {
    if (privacySignal || !cookieStuck) return;
    var now = readConsent();
    if (now === consent) return;
    var previous = consent;
    consent = now;
    if (now === "accepted") {
      // Accepted elsewhere (another tab, the main site): the cookie there already has the consented identity. Reload
      // so that this page starts from it, instead of copying the in-memory pre-choice id over it. The reload also
      // starts Mintlify's analytics.
      syncMintlify();
      location.reload();
      return;
    }
    stopped = now === "rejected";
    if (started) {
      if (previous === "accepted") window.posthog.reset(true);
      window.posthog.set_config({ persistence: "memory" });
    }
    clearAnalyticsStorage();
    syncMintlify();
    if (now === null) buildBanner(false);
    else if (banner && !banner.hidden) hideBanner();
  }
  window.addEventListener("focus", recheck);
  document.addEventListener("visibilitychange", recheck);

  function openPrefs(opener) {
    lastFocus = opener || document.activeElement;
    buildBanner(true);
  }

  document.addEventListener(
    "click",
    function (ev) {
      var el = ev.target.closest && ev.target.closest("[data-cc-choice],[data-cc-close],a[href$='" + PREFS_HASH + "']");
      if (!el) return;
      if (el.hasAttribute("data-cc-choice")) { choose(el.getAttribute("data-cc-choice")); return; }
      if (el.hasAttribute("data-cc-close")) { hideBanner(); return; }
      ev.preventDefault();
      ev.stopPropagation();
      if (!privacySignal) openPrefs(el);
    },
    true,
  );

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && banner && !banner.hidden && lastFocus) hideBanner();
  });

  // Footer links added in docs.json: translate them, and hide the preferences link under DNT/GPC.
  function decorateLinks() {
    var t = TEXT[lang()];
    document.querySelectorAll("a[href$='" + PREFS_HASH + "']").forEach(function (a) {
      a.classList.add("cc-prefs-link");
      if (a.textContent !== t.prefs) a.textContent = t.prefs;
      var li = a.closest("li") || a;
      li.hidden = privacySignal;
    });
  }

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(function () {
    if (!privacySignal && !consent) buildBanner(false);
    else if (!privacySignal && location.hash === PREFS_HASH) openPrefs(null);
    decorateLinks();
    // Mintlify swaps pages without reloading: re-translate, and keep the banner in the page's language.
    window.addEventListener("mintlify:navigate", function () {
      pageview();
      decorateLinks();
      // Only when the page language changed; rebuilding must not pull focus back to the first button.
      if (banner && !banner.hidden && banner.getAttribute("lang") !== lang()) buildBanner(!!lastFocus, true);
    });
    window.addEventListener("resize", reserveSpace);
    // The footer is rendered by React and can appear after this script runs: look again a few times.
    [500, 1500, 4000].forEach(function (ms) { setTimeout(decorateLinks, ms); });
    window.addEventListener("hashchange", function () {
      if (location.hash === PREFS_HASH && !privacySignal) openPrefs(null);
    });
  });
})();
