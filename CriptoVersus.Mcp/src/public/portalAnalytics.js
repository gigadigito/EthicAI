(() => {
  const measurementId = document.currentScript?.dataset.measurementId;
  if (!measurementId || !/^G-[A-Z0-9]+$/.test(measurementId)) return;

  const preferenceKey = "cv_mcp_analytics_consent";
  const disableKey = `ga-disable-${measurementId}`;
  const preferences = document.getElementById("analyticsPreferences");
  const allow = document.getElementById("analyticsAllow");
  const decline = document.getElementById("analyticsDecline");
  const status = document.getElementById("analyticsStatus");
  const openPreferences = document.getElementById("analyticsOpen");
  const closePreferences = document.getElementById("analyticsClose");
  const advertisingDenied = {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied"
  };
  const eventNames = {
    website: "mcp_portal_website_click",
    documentation: "mcp_portal_documentation_click",
    connect: "mcp_portal_connect_click"
  };

  let initialized = false;
  let active = false;
  let storageUnavailable = false;

  function privacyBlocked() {
    return navigator.globalPrivacyControl === true ||
      [navigator.doNotTrack, window.doNotTrack].includes("1");
  }

  function gtag() {
    window.dataLayer.push(arguments);
  }

  function sendEvent(name) {
    if (!active || privacyBlocked()) return;
    gtag("event", name, { send_to: measurementId, traffic_source_type: "web_portal" });
  }

  function initializeTag() {
    initialized = true;
    window.dataLayer = window.dataLayer || [];
    gtag("consent", "default", { ...advertisingDenied, analytics_storage: "denied" });
    gtag("consent", "update", { ...advertisingDenied, analytics_storage: "granted" });
    gtag("js", new Date());
    gtag("set", {
      traffic_source_type: "web_portal",
      page_location: new URL("/", window.location.origin).href,
      page_referrer: "",
      ignore_referrer: true
    });
    gtag("config", measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: "none",
      cookie_prefix: "cv_mcp",
      cookie_flags: "SameSite=Lax;Secure"
    });
    sendEvent("page_view");

    const tag = document.createElement("script");
    tag.async = true;
    tag.referrerPolicy = "no-referrer";
    tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.append(tag);
  }

  function applyPreference() {
    let stored;
    try {
      stored = localStorage.getItem(preferenceKey);
    } catch {
      storageUnavailable = true;
    }
    const blocked = privacyBlocked() || storageUnavailable;
    const enabled = stored === "granted" && !blocked;
    const changed = active !== enabled;
    active = enabled;
    window[disableKey] = !active;
    if (active && !initialized) {
      initializeTag();
    } else if (initialized && changed) {
      gtag("consent", "update", { ...advertisingDenied, analytics_storage: active ? "granted" : "denied" });
    }

    allow.disabled = blocked || active;
    decline.disabled = stored === "denied";
    const statusKey = blocked ? "analyticsBlocked" : active ? "analyticsActive" : "analyticsInactive";
    status.setAttribute("data-i18n", statusKey);
    status.textContent = t(statusKey);
    return stored !== "granted" && stored !== "denied" && !blocked;
  }

  function savePreference(value) {
    try {
      localStorage.setItem(preferenceKey, value);
      storageUnavailable = false;
    } catch {
      storageUnavailable = true;
    }
    applyPreference();
  }

  function closeBanner() {
    const focusWasInside = preferences.contains(document.activeElement);
    preferences.hidden = true;
    if (focusWasInside) openPreferences.focus({ preventScroll: true });
  }

  openPreferences.addEventListener("click", () => {
    preferences.hidden = false;
    closePreferences.focus();
  });
  closePreferences.addEventListener("click", closeBanner);
  preferences.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeBanner();
  });
  allow.addEventListener("click", (event) => {
    if (!event.isTrusted || privacyBlocked()) return;
    savePreference("granted");
    if (active) closeBanner();
  });
  decline.addEventListener("click", (event) => {
    if (!event.isTrusted) return;
    savePreference("denied");
    closeBanner();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== preferenceKey && event.key !== null) return;
    if (applyPreference()) preferences.hidden = false;
    else closeBanner();
  });
  for (const [action, name] of Object.entries(eventNames)) {
    document.querySelectorAll(`[data-portal-event="${action}"]`).forEach((element) => {
      element.addEventListener("click", (event) => {
        if (event.isTrusted) sendEvent(name);
      });
    });
  }
  document.addEventListener("mcp:portal-endpoint-copied", () => sendEvent("mcp_portal_copy_endpoint"));

  openPreferences.hidden = false;
  preferences.hidden = !applyPreference();
})();
