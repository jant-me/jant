import { defineConfig } from "vitest/config";
import { resolve } from "path";
import { SlowFirstSequencer } from "./dev/vitest-sequencer.js";

export default defineConfig({
  define: {
    __JANT_DEV__: "false",
    __JANT_VERSION__: JSON.stringify("test-version"),
    __CLIENT_JS_FILE__: JSON.stringify("/_assets/client.js"),
    __CLIENT_AUTH_JS_FILE__: JSON.stringify("/_assets/client-auth.js"),
    __CLIENT_COMPOSE_PRELOAD__: JSON.stringify([]),
    __CLIENT_CSS_FILE__: JSON.stringify("/_assets/client.css"),
    __CLIENT_AUTHOR_CSS_FILE__: JSON.stringify("/_assets/client-author.css"),
    __CLIENT_SHARE_CSS_FILE__: JSON.stringify("/_assets/client-share.css"),
    __CLIENT_WANDER_CSS_FILE__: JSON.stringify("/_assets/client-wander.css"),
    __CLIENT_CJK_CSS_FILE__: JSON.stringify("/_assets/client-cjk.css"),
    __CLIENT_CJK_TC_CSS_FILE__: JSON.stringify("/_assets/client-cjk-tc.css"),
    __CLIENT_CJK_JP_CSS_FILE__: JSON.stringify("/_assets/client-cjk-jp.css"),
    __CLIENT_CJK_KR_CSS_FILE__: JSON.stringify("/_assets/client-cjk-kr.css"),
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
      "@lingui/core/macro": resolve(
        __dirname,
        "src/__tests__/helpers/lingui-core-macro-mock.ts",
      ),
    },
  },
  test: {
    globals: true,
    // The CLI auto-loads `packages/core/.env.node` on any DB-touching command,
    // filling in every variable a test just deleted — a developer's local
    // DATABASE_URL, SITE_RESOLUTION_MODE or INTERNAL_ADMIN_TOKEN would decide
    // what these tests assert, and only on their machine. An empty
    // `JANT_ENV_FILE` turns the auto-load off for the whole suite.
    //
    // Wrangler holds each command open for about two seconds to report usage.
    // The tests that migrate a local D1 run it dozens of times, so that wait
    // was most of what they took.
    env: {
      JANT_ENV_FILE: "",
      WRANGLER_SEND_METRICS: "false",
    },
    // Concurrent tests here start whole processes. Vitest's default of five
    // would crowd out the other workers on a four-core CI machine, whose tests
    // have five seconds each.
    maxConcurrency: 3,
    sequence: { sequencer: SlowFirstSequencer },
    // happy-dom fetches an iframe's page when one is attached; embed previews
    // would reach YouTube and X from the test run. No test reads a frame's
    // document, so frames stay empty.
    environmentOptions: {
      happyDOM: { settings: { disableIframePageLoading: true } },
    },
    include: [
      "src/**/__tests__/**/*.test.ts",
      "src/**/__tests__/**/*.test.tsx",
    ],
  },
});
