import { describe, expect, it } from "vitest";
import { isBlockedWebhookUrl } from "../src/ssrf.js";
import { loadConfig } from "../src/config.js";

describe("auditoria 12/12 — SSRF IPv6", () => {
  it("bloqueia link-local, unique-local e metadata IPv6", () => {
    expect(isBlockedWebhookUrl("http://[fe80::1]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[febf::1]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[fd00:ec2::254]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[fc00::1]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[::]/")).toBe(true);
  });
  it("bloqueia IPv4 embutido em formas traduzidas", () => {
    expect(isBlockedWebhookUrl("http://[64:ff9b::a9fe:a9fe]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[64:ff9b:1::a9fe:a9fe]/")).toBe(true);
    expect(isBlockedWebhookUrl("http://[::ffff:0:a9fe:a9fe]/")).toBe(true);
  });
  it("permite ::1 e IPv6 público", () => {
    expect(isBlockedWebhookUrl("http://[::1]:4000/hook")).toBe(false);
    expect(isBlockedWebhookUrl("https://[2606:4700:4700::1111]/hook")).toBe(false);
  });
});

describe("auditoria 12/12 — config", () => {
  it("host padrão é loopback", () => {
    expect(loadConfig({}).host).toBe("127.0.0.1");
  });
  it("parse de inteiro é estrito e com teto", () => {
    expect(() => loadConfig({ PORT: "3000abc" })).toThrow();
    expect(() => loadConfig({ PORT: "99999" })).toThrow();
  });
});
