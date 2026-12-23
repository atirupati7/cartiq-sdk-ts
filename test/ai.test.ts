import { readFileSync } from "node:fs";
import { asSchema } from "ai";
import { describe, expect, it } from "vitest";
import { cartiqTools } from "../src/ai.js";
import { client, json, refusal } from "./helpers.js";

interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  schema: { type: string };
}

interface Operation {
  operationId: string;
  description: string;
  parameters: Parameter[];
}

const spec = JSON.parse(readFileSync(new URL("../spec/openapi.json", import.meta.url), "utf8"));
const prefix = "/markets/{jurisdiction}/v1/";
const operations = Object.entries(spec.paths as Record<string, { get: Operation }>)
  .filter(([path]) => path.startsWith(prefix))
  .map(([path, { get }]) => ({ ...get, path: path.slice(prefix.length) }));

const callContext = { toolCallId: "test-call", messages: [], context: {} };

describe("cartiqTools", () => {
  it("exposes exactly the spec tools and accepts a subset, including none", () => {
    const { cartiq } = client();
    expect(Object.keys(cartiqTools(cartiq)).sort()).toEqual(
      operations.map((op) => op.operationId).sort(),
    );
    expect(Object.keys(cartiqTools(cartiq, { only: ["search", "product"] })).sort()).toEqual([
      "product",
      "search",
    ]);
    expect(cartiqTools(cartiq, { only: [] })).toEqual({});
  });

  it.each(operations)("describes and calls $operationId", async (op) => {
    const { cartiq, calls } = client({}, json({ operation: op.operationId }));
    const entry = cartiqTools(cartiq, { only: [op.operationId] })[op.operationId]!;
    const query = op.parameters.filter((p) => p.in === "query");
    const required = query.filter((p) => p.required);
    const input = Object.fromEntries(
      required.map((p) => [p.name, p.schema.type === "array" ? ["first", "second"] : "sample"]),
    );

    expect(entry.description).toBe(op.description);
    const schema = asSchema(entry.inputSchema);
    expect(Object.keys((await schema.jsonSchema).properties!)).toEqual(query.map((p) => p.name));
    expect(await schema.validate!(input)).toEqual({ success: true, value: input });
    await expect(entry.execute!(input, callContext)).resolves.toEqual({
      operation: op.operationId,
    });
    expect(calls[0]!.url.pathname).toBe(`/markets/sg/v1/${op.path}`);
    for (const p of required) expect(calls[0]!.url.searchParams.has(p.name)).toBe(true);
  });

  it("rejects missing, out-of-range and extra parameters", async () => {
    const { cartiq } = client();
    const tools = cartiqTools(cartiq);
    const search = asSchema(tools.search!.inputSchema);
    for (const input of [{}, { q: "charger", limit: 0 }, { q: "charger", jurisdiction: "us" }]) {
      expect((await search.validate!(input)).success).toBe(false);
    }
    const compare = asSchema(tools.compare!.inputSchema);
    expect((await compare.validate!({ sku_ids: ["one"] })).success).toBe(false);
  });

  it("keeps nested parameter schemas independent across tool sets", async () => {
    const { cartiq } = client();
    async function itemSchema() {
      const { compare } = cartiqTools(cartiq, { only: ["compare"] });
      const schema = await asSchema(compare!.inputSchema).jsonSchema;
      const ids = schema.properties!.sku_ids;
      if (!ids || typeof ids === "boolean") throw new Error("Missing sku_ids schema");
      return ids.items;
    }
    const items = await itemSchema();
    expect(items).toMatchObject({ type: "string" });
    expect(await itemSchema()).not.toBe(items);
  });

  it("returns API refusals but throws transport failures", async () => {
    const refused = client({ maxRetries: 0 }, refusal("not_in_epoch", 404));
    await expect(
      cartiqTools(refused.cartiq).product!.execute!({ sku_id: "missing" }, callContext),
    ).resolves.toEqual({ code: "not_in_epoch", error: "refused: not_in_epoch" });

    const disconnected = client({ maxRetries: 0 }, new TypeError("offline"));
    await expect(
      cartiqTools(disconnected.cartiq).describe!.execute!({}, callContext),
    ).rejects.toMatchObject({ code: "connection_error" });
  });

  it("preserves repeated query values and the client's market", async () => {
    const { cartiq, calls } = client({ market: "jp" });
    const facets = ["connector=usb-c", "wattage=65w"];
    await cartiqTools(cartiq).search!.execute!(
      { q: "usb-c charger", facets, limit: 5 },
      callContext,
    );

    expect(calls[0]!.url.pathname).toBe("/markets/jp/v1/search");
    expect(calls[0]!.url.searchParams.getAll("facets")).toEqual(facets);
    expect(calls[0]!.url.searchParams.get("limit")).toBe("5");
  });
});
