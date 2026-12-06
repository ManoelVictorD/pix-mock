import { afterEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { authHeaders, makeTestApp } from "./helpers.js";

let apps: BuiltApp[] = [];

afterEach(async () => {
  for (const a of apps) await a.app.close();
  apps = [];
});

async function bootTwiceSameSeed(): Promise<{ first: string[]; second: string[] }> {
  const run = async (): Promise<string[]> => {
    const built = makeTestApp({ PIX_MOCK_SEED: "seed-deterministica" });
    apps.push(built);
    const ids: string[] = [];
    for (const amount of [1000, 2590, 99999]) {
      const res = await built.app.inject({
        method: "POST",
        url: "/v1/charges",
        headers: authHeaders(),
        payload: { amount_cents: amount },
      });
      ids.push(res.json().id as string);
    }
    return ids;
  };
  const first = await run();
  const second = await run();
  return { first, second };
}

describe("determinismo (seed fixa)", () => {
  it("mesmo seed -> mesmos txids em 2 boots", async () => {
    const { first, second } = await bootTwiceSameSeed();
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
  });

  it("mesmo seed -> mesmos BR Codes em 2 boots", async () => {
    const collect = async (): Promise<string[]> => {
      const built = makeTestApp({ PIX_MOCK_SEED: "seed-deterministica" });
      apps.push(built);
      const codes: string[] = [];
      for (const amount of [1000, 2590]) {
        const res = await built.app.inject({
          method: "POST",
          url: "/v1/charges",
          headers: authHeaders(),
          payload: { amount_cents: amount },
        });
        codes.push(res.json().brcode as string);
      }
      return codes;
    };
    expect(await collect()).toEqual(await collect());
  });

  it("mesmo seed -> mesma sequência de eventos em 2 boots", async () => {
    const collect = async (): Promise<string[]> => {
      const built = makeTestApp({ PIX_MOCK_SEED: "seed-deterministica" });
      apps.push(built);
      const created = await built.app.inject({
        method: "POST",
        url: "/v1/charges",
        headers: authHeaders(),
        payload: { amount_cents: 5000 },
      });
      const id = created.json().id as string;
      await built.app.inject({
        method: "POST",
        url: `/v1/charges/${id}/simulate-pay`,
        headers: authHeaders(),
        payload: {},
      });
      await built.app.inject({
        method: "POST",
        url: `/v1/charges/${id}/simulate-refund`,
        headers: authHeaders(),
        payload: { amount_cents: 2000 },
      });
      const detail = await built.app.inject({
        method: "GET",
        url: `/v1/charges/${id}`,
        headers: authHeaders(),
      });
      return detail.json().events.map((e: { type: string }) => e.type);
    };
    const first = await collect();
    const second = await collect();
    expect(first).toEqual(["charge.created", "charge.paid", "charge.refunded"]);
    expect(second).toEqual(first);
  });

  it("seed diferente -> txids diferentes", async () => {
    const collect = async (seed: string): Promise<string> => {
      const built = makeTestApp({ PIX_MOCK_SEED: seed });
      apps.push(built);
      const res = await built.app.inject({
        method: "POST",
        url: "/v1/charges",
        headers: authHeaders(),
        payload: { amount_cents: 1000 },
      });
      return res.json().id as string;
    };
    expect(await collect("seed-a")).not.toBe(await collect("seed-b"));
  });
});
