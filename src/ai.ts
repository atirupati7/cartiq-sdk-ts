import { type JSONSchema7, jsonSchema, type Tool, tool } from "ai";
import { fromJSONSchema } from "zod";
import type { CartIQ, QueryParams } from "./client.js";
import { isRefusal } from "./errors.js";
import { toolSchemas } from "./tool-schemas.js";

/** Expose CartIQ's market tools to the Vercel AI SDK, optionally limited by API tool name. */
export function cartiqTools(
  client: CartIQ,
  { only }: { only?: string[] } = {},
): Record<string, Tool<QueryParams, unknown>> {
  const tools: Record<string, Tool<QueryParams, unknown>> = {};
  for (const { name, description, schema } of toolSchemas(only)) {
    const validator = fromJSONSchema(schema as Parameters<typeof fromJSONSchema>[0]);
    tools[name] = tool({
      description,
      inputSchema: jsonSchema<QueryParams>(schema as JSONSchema7, {
        validate(input) {
          const result = validator.safeParse(input);
          // Keep omitted options omitted so the server chooses its defaults.
          return result.success
            ? { success: true, value: input as QueryParams }
            : { success: false, error: result.error };
        },
      }),
      async execute(input, { abortSignal }) {
        try {
          return await client.request(name, input, { signal: abortSignal });
        } catch (err) {
          // The CommonJS entry points can bundle separate copies of CartIQError.
          if (
            err instanceof Error &&
            err.name === "CartIQError" &&
            "body" in err &&
            isRefusal(err.body)
          ) {
            return { code: err.body.code, error: err.body.error };
          }
          throw err;
        }
      },
    });
  }
  return tools;
}
