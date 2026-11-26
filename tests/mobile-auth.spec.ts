import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The iOS app authenticates /api/mobile/* with its Supabase access token. These
// pin that a request without a valid token never gets a client, and that a
// valid one gets a client acting as THAT user (so RLS scopes every query).

const getClaims = vi.fn();
const createClient = vi.fn((..._args: unknown[]) => ({ auth: { getClaims } }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));

const { bearerClient } = await import("@/lib/supabase/bearer");

function req(headers: Record<string, string> = {}) {
  return new NextRequest("https://example.com/api/mobile/x", { method: "POST", headers });
}

beforeEach(() => {
  getClaims.mockReset();
  createClient.mockClear();
});

describe("bearerClient", () => {
  it("returns null with no Authorization header", async () => {
    expect(await bearerClient(req())).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("returns null for a non-Bearer scheme", async () => {
    expect(await bearerClient(req({ authorization: "Basic abc" }))).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("returns null when the token does not verify", async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error("invalid JWT") });
    expect(await bearerClient(req({ authorization: "Bearer bad" }))).toBeNull();
  });

  it("returns null when the claims carry no user id", async () => {
    getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    expect(await bearerClient(req({ authorization: "Bearer tok" }))).toBeNull();
  });

  it("returns a client acting as the token's user", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
    const auth = await bearerClient(req({ authorization: "Bearer tok-123" }));
    expect(auth?.userId).toBe("user-1");
    expect(getClaims).toHaveBeenCalledWith("tok-123");
    const opts = createClient.mock.calls[0][2] as { global: { headers: Record<string, string> } };
    expect(opts.global.headers.Authorization).toBe("Bearer tok-123");
  });
});
