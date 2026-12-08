import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { startTestApp, TEST_ADMIN_TOKEN } from "./helpers/testApp.js";

const script = readFileSync(new URL("../../src/public/portalAnalytics.js", import.meta.url), "utf8");
const measurementId = "G-PORTALTEST";
const preferenceKey = "cv_mcp_analytics_consent";
const disableKey = `ga-disable-${measurementId}`;
const actions = ["website", "documentation", "connect"] as const;
const privateValue = "private-analytics-fixture";

test("pilot portal is opt-in, bilingual and independent of tool permissions", async (t) => {
  const apps = await Promise.all([false, true].map((enabled) =>
    startTestApp({
      apiBaseUrl: "http://127.0.0.1:1",
      env: enabled ? { MCP_PUBLIC_ENABLED: "true", MCP_COMMERCIAL_PILOT_PORTAL_ENABLED: "true" }
        : { MCP_PUBLIC_ENABLED: "true" }
    })));
  for (const app of apps) t.after(() => app.close());
  const [disabled, enabled] = await Promise.all(apps.map((app) => app.request("/")));
  assert.doesNotMatch(disabled.text, /id="commercial-pilot"/);
  const section = enabled.text.match(/<section class="section" id="commercial-pilot"[\s\S]*?<\/section>/)?.[0];
  assert.ok(section);
  const source = (await apps[1].request("/app.js")).text;
  const declarations = source.match(/const translations = \{[\s\S]*?\n\};/)?.[0];
  assert.ok(declarations);
  const translations = runInNewContext(`${declarations}\ntranslations`) as Record<string, Record<string, string>>;
  for (const [, key] of section.matchAll(/data-i18n="([^"]+)"/g)) {
    assert.ok(translations.en[key]?.length && translations.pt[key]?.length, key);
    assert.notEqual(translations.en[key], translations.pt[key], key);
  }
  for (const credentials of [[undefined, undefined], [TEST_ADMIN_TOKEN, TEST_ADMIN_TOKEN],
    apps.map((app) => app.createWalletToken())]) {
    const catalogs = await Promise.all(apps.map((app, index) => app.request("/mcp", {
      token: credentials[index], body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }
    })));
    assert.equal(catalogs[0].status, 200);
    assert.deepEqual(catalogs[0].json.result.tools, catalogs[1].json.result.tools);
  }
});

type Listener = (event: { isTrusted?: boolean; key?: string | null }) => void;

function browser(options: { preference?: string; gpc?: boolean; dnt?: string; storageBlocked?: boolean } = {}) {
  const handlers = new Map<string, Listener>();
  const bind = (target: string) => (type: string, listener: Listener) => {
    handlers.set(`${target}:${type}`, listener);
  };
  const selectors = [...actions.map((action) => `[data-portal-event="${action}"]`), "analyticsPreferences",
    "analyticsAllow", "analyticsDecline", "analyticsStatus", "analyticsOpen", "analyticsClose"];
  const elements = new Map(selectors.map((name) => [name, {
    addEventListener: bind(name),
    setAttribute: () => {},
    contains: () => false,
    focus: () => {},
    hidden: true,
    disabled: false,
    textContent: ""
  }]));
  const inserted: { src?: string; referrerPolicy?: string }[] = [];
  const storage = new Map<string, string>();
  if (options.preference) storage.set(preferenceKey, options.preference);
  const storageState = { failWrites: false };
  const window: Record<string, unknown> = {
    addEventListener: bind("window"),
    location: { href: `https://mcp.criptoversus.com/?token=${privateValue}#wallet`, origin: "https://mcp.criptoversus.com" }
  };

  runInNewContext(script, {
    window, URL,
    navigator: { globalPrivacyControl: options.gpc, doNotTrack: options.dnt },
    localStorage: {
      getItem: (key: string) => {
        if (options.storageBlocked) throw new Error();
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (options.storageBlocked || storageState.failWrites) throw new Error();
        storage.set(key, value);
      }
    },
    document: {
      currentScript: { dataset: { measurementId } },
      referrer: `https://example.test/?wallet=${privateValue}`,
      getElementById: (id: string) => elements.get(id),
      querySelectorAll: (selector: string) => [elements.get(selector)],
      addEventListener: bind("document"),
      createElement: () => ({}),
      head: { append: (node: object) => inserted.push(node) }
    },
    t: (key: string) => key
  });

  const commands = () => Array.from((window.dataLayer ?? []) as ArrayLike<ArrayLike<unknown>>, (entry) => Array.from(entry));
  return {
    window, commands, inserted, storage, storageState, elements,
    events: () => commands().filter(([type]) => type === "event").map((entry) => entry[1]),
    dispatch: (target: string, type: string, event: Parameters<Listener>[0] = { isTrusted: true }) => {
      const listener = handlers.get(`${target}:${type}`);
      assert.ok(listener);
      listener(event);
    }
  };
}

test("only an enabled portal receives its public Measurement ID and narrow CSP", async (t) => {
  for (const [flag, id, enabled] of [
    [undefined, measurementId, false],
    ["true", 'G-TEST"><script>', false],
    ["true", measurementId, true]
  ] as const) {
    const app = await startTestApp({
      apiBaseUrl: "http://127.0.0.1:1",
      env: {
        ...(flag ? { MCP_GA4_PORTAL_ENABLED: flag } : {}),
        MCP_GA4_MEASUREMENT_ID: id,
        MCP_GA4_API_SECRET: privateValue
      }
    });
    t.after(() => app.close());
    const response = await app.request("/");
    const csp = response.headers.get("Content-Security-Policy");
    assert.equal(response.text.includes(`data-measurement-id="${measurementId}"`), enabled);
    assert.equal(response.text.includes('src="/portalAnalytics.js"'), enabled);
    assert.doesNotMatch(response.text, new RegExp(`${privateValue}|${TEST_ADMIN_TOKEN}|G-TEST"`));
    if (enabled) {
      assert.match(csp ?? "", /script-src 'self' https:\/\/www\.googletagmanager\.com\/gtag\//);
      assert.doesNotMatch(csp ?? "", /unsafe-inline|unsafe-eval|doubleclick|googleadservices/);
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      assert.equal((await app.request("/portalAnalytics.js")).status, 200);
    } else {
      assert.equal(csp, null);
    }
    const guide = await app.request("/llms.txt");
    assert.doesNotMatch(guide.text, /portalAnalytics|G-PORTALTEST/);
    assert.equal(guide.headers.get("Content-Security-Policy"), null);
  }
});

test("consent gates Google, emits a single sanitized page view and tracks actual portal interactions", () => {
  const page = browser();
  assert.equal(page.elements.get("analyticsPreferences")?.hidden, false);
  assert.equal(page.elements.get("analyticsOpen")?.hidden, false);
  page.dispatch("analyticsClose", "click");
  assert.equal(page.elements.get("analyticsPreferences")?.hidden, true);
  assert.equal(page.storage.has(preferenceKey), false);
  page.dispatch("analyticsOpen", "click");
  assert.equal(page.elements.get("analyticsPreferences")?.hidden, false);
  const connect = '[data-portal-event="connect"]';
  page.dispatch(connect, "click");
  page.dispatch("analyticsAllow", "click", { isTrusted: false });
  assert.equal(page.inserted.length, 0);
  assert.deepEqual(page.events(), []);

  page.dispatch("analyticsAllow", "click");
  assert.equal(page.elements.get("analyticsPreferences")?.hidden, true);
  assert.equal(page.inserted[0].src, `https://www.googletagmanager.com/gtag/js?id=${measurementId}`);
  assert.equal(page.inserted[0].referrerPolicy, "no-referrer");
  const commands = JSON.parse(JSON.stringify(page.commands()));
  assert.deepEqual(commands[0], ["consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied"
  }]);
  assert.equal(commands[1][2].analytics_storage, "granted");
  assert.equal(commands.find((entry: unknown[]) => entry[0] === "config")[2].send_page_view, false);
  const defaults = commands.find((entry: unknown[]) => entry[0] === "set")[1];
  assert.equal(defaults.page_location, "https://mcp.criptoversus.com/");
  assert.equal(defaults.page_referrer, "");
  assert.equal(defaults.traffic_source_type, "web_portal");
  page.dispatch(connect, "click", { isTrusted: false });
  for (const action of actions) page.dispatch(`[data-portal-event="${action}"]`, "click");
  page.dispatch("document", "mcp:portal-endpoint-copied");
  page.dispatch("analyticsAllow", "click");
  assert.equal(page.inserted.length, 1);
  assert.deepEqual(page.events(), ["page_view", "mcp_portal_website_click", "mcp_portal_documentation_click",
    "mcp_portal_connect_click", "mcp_portal_copy_endpoint"]);
  assert.doesNotMatch(JSON.stringify(page.commands()), new RegExp(privateValue));
  for (const entry of page.commands().filter(([type]) => type === "event")) {
    assert.equal((entry[2] as { traffic_source_type: string }).traffic_source_type, "web_portal");
  }
});

test("declining, withdrawing or a browser privacy preference keeps collection off", () => {
  for (const settings of [{ preference: "denied" }, { preference: "granted", gpc: true },
    { preference: "granted", dnt: "1" }, { storageBlocked: true }]) {
    const page = browser(settings);
    assert.equal(page.window[disableKey], true);
    assert.deepEqual(page.inserted, []);
    assert.deepEqual(page.events(), []);
  }
  const freshPage = browser();
  freshPage.dispatch("analyticsDecline", "click");
  assert.equal(freshPage.storage.get(preferenceKey), "denied");
  assert.deepEqual(freshPage.inserted, []);

  const page = browser({ preference: "granted" });
  assert.equal(page.elements.get("analyticsPreferences")?.hidden, true);
  assert.deepEqual(page.events(), ["page_view"]);
  page.storage.set(preferenceKey, "denied");
  page.dispatch("window", "storage", { key: preferenceKey });
  assert.equal(page.window[disableKey], true);
  page.dispatch('[data-portal-event="website"]', "click");
  assert.deepEqual(page.events(), ["page_view"]);

  page.dispatch("analyticsAllow", "click");
  assert.equal(page.window[disableKey], false);
  assert.equal(page.inserted.length, 1);
  assert.deepEqual(page.events(), ["page_view"]);
  page.storageState.failWrites = true;
  page.dispatch("analyticsDecline", "click");
  assert.equal(page.window[disableKey], true);
  page.dispatch('[data-portal-event="website"]', "click");
  assert.deepEqual(page.events(), ["page_view"]);
});
