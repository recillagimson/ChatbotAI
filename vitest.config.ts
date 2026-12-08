import { defineConfig } from "vitest/config";
import path from "path";

// Minimal vitest config: wires up the "@/*" path alias (mirrors
// tsconfig.json's "paths") so lib/* unit tests can import via "@/lib/...",
// and scopes `test.include` to the pure unit specs so a bare
// `npx vitest run` doesn't sweep in the existing @playwright/test specs
// (tests/inbound-media.spec.ts, tests/memory.spec.ts) or lib/sanitize.test.mts.
export default defineConfig({
  test: {
    include: [
      "tests/link-flow*.spec.ts",
      "tests/working-hours*.spec.ts",
      "tests/keyword-tag-match*.spec.ts",
      "tests/mobile-auth*.spec.ts",
      "tests/admin-reset-password*.spec.ts",
      "tests/instagram-links*.spec.ts",
      "tests/flow-state*.spec.ts",
      "tests/lead-facts*.spec.ts",
      "tests/sent-state*.spec.ts",
      "tests/manual-followups*.spec.ts",
      "tests/kb-access*.spec.ts",
      "tests/conversation-screen*.spec.ts",
      "tests/spam-detect*.spec.ts",
      "tests/rejection-detect*.spec.ts",
      "tests/max-bubbles*.spec.ts",
      "tests/script-guard*.spec.ts",
      "tests/intake*.spec.ts",
      "tests/handoff-detect*.spec.ts",
      "tests/openai-retry*.spec.ts",
      "tests/dashboard-row-bounds*.spec.ts",
      "tests/analytics-identity*.spec.ts",
      "tests/manychat-flows*.spec.ts",
      "tests/cache-live-reads*.spec.ts",
      "tests/chat-scroll*.spec.ts",
      "tests/stats-range*.spec.ts",
      "tests/thread-media*.spec.ts",
      "tests/lazy-media*.spec.ts",
      "tests/requests-pane*.spec.ts",
      "tests/keyed-suspense*.spec.ts",
      "tests/middleware-matcher*.spec.ts",
      "tests/knowledge-in-prompt*.spec.ts",
      "tests/section-edits*.spec.ts",
      "tests/change-requests-safety*.spec.ts",
      "tests/section-versions*.spec.ts",
      "tests/training*.spec.ts",
      "tests/change-assistant-repair*.spec.ts",
      "tests/manual-reply*.spec.ts",
      "tests/ai-silence*.spec.ts",
      "tests/follows*.spec.ts",
      "tests/reply-gates*.spec.ts",
      "tests/send-welcome*.spec.ts",
      "tests/welcome-always*.spec.ts",
      "tests/bot-off-tag*.spec.ts",
      "tests/bot-on*.spec.ts",
      "tests/followup-ai*.spec.ts",
      "tests/tiktok*.spec.ts",
      "tests/followup-asset*.spec.ts",
      "tests/reply-provider*.spec.ts",
      "tests/usage-log*.spec.ts",
      "tests/prompt-cache*.spec.ts",
      "tests/model-tiers*.spec.ts",
      "tests/promised-followups*.spec.ts",
      "tests/lead-contact*.spec.ts",
      "tests/lead-status*.spec.ts",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
    },
  },
  // tsconfig.json keeps "jsx": "preserve" for Next's own compiler, which Vite would
  // copy and leave JSX untransformed. Compile it here so a spec can import a .tsx
  // component and render it (tests/follows-render.spec.ts).
  oxc: {
    jsx: { runtime: "automatic" },
  },
});
