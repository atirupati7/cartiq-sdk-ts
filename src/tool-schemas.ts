import { paths } from "../spec/openapi.json";

const PREFIX = "/markets/{jurisdiction}/v1/";

// The client supplies the market. Only query parameters belong in a tool's input.
export function* toolSchemas(only?: string[]) {
  for (const [path, item] of Object.entries(paths)) {
    if (!path.startsWith(PREFIX) || !("get" in item)) continue;
    const name = path.slice(PREFIX.length);
    if (only && !only.includes(name)) continue;
    const operation = item.get;
    const query =
      "parameters" in operation ? operation.parameters.filter((p) => p.in === "query") : [];
    const properties = Object.fromEntries(
      query.map((p) => [
        p.name,
        { ...p.schema, ...("description" in p && { description: p.description }) },
      ]),
    );
    yield {
      name,
      description: "description" in operation ? operation.description : operation.summary,
      schema: {
        type: "object" as const,
        properties: structuredClone(properties),
        required: query.filter((p) => p.required).map((p) => p.name),
        additionalProperties: false,
      },
    };
  }
}
