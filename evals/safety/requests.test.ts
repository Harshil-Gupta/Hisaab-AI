import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { readJson, readUpload, sameOrigin } from "../../lib/server/http";

describe("request boundaries", () => {
  it("accepts the browser's host when Next normalizes the internal request URL", () => {
    const request = new NextRequest("http://localhost:3100/api/assistant", {
      method: "POST", headers: { host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100", "sec-fetch-site": "same-origin" },
    });
    expect(() => sameOrigin(request)).not.toThrow();
  });

  it("rejects a non-matching browser origin", () => {
    const request = new NextRequest("https://hisaab.example/api/assistant", { method: "POST", headers: { origin: "https://different.example" } });
    expect(() => sameOrigin(request)).toThrow("Requests must come from this workspace.");
  });

  it("rejects cross-site fetches when the origin header is missing", () => {
    const request = new NextRequest("https://hisaab.example/api/assistant", { method: "POST", headers: { "sec-fetch-site": "cross-site" } });
    expect(() => sameOrigin(request)).toThrow("Requests must come from this workspace.");
  });

  it("enforces a JSON byte limit even when Content-Length is absent", async () => {
    const request = new Request("https://hisaab.example/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(50) }) });
    await expect(readJson(request, 16)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects malformed JSON and an empty file upload", async () => {
    const malformed = new Request("https://hisaab.example/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    const form = new FormData();
    form.append("file", new File([], "empty.pdf", { type: "application/pdf" }));
    const upload = new Request("https://hisaab.example/api/documents", { method: "POST", body: form });
    await expect(readJson(malformed)).rejects.toMatchObject({ status: 400 });
    await expect(readUpload(upload, 200)).rejects.toMatchObject({ status: 400 });
  });
});
