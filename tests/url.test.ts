import { describe, expect, it } from "vitest";
import { normalizePgUrl } from "@/db/url";

describe("normalizePgUrl", () => {
  it("remplace sslmode=require par verify-full et garde les autres paramètres", () => {
    const out = normalizePgUrl("postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
    const u = new URL(out);
    expect(u.searchParams.get("sslmode")).toBe("verify-full");
    expect(u.searchParams.get("channel_binding")).toBe("require");
    expect(u.username).toBe("u");
    expect(u.hostname).toBe("ep-x-pooler.eu-central-1.aws.neon.tech");
  });

  it("ne touche pas aux autres modes ni aux URL sans sslmode", () => {
    expect(normalizePgUrl("postgres://h/db?sslmode=disable")).toContain("sslmode=disable");
    expect(normalizePgUrl("postgres://h/db")).toBe("postgres://h/db");
  });
});
