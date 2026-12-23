// Run with a CartIQ key and AI Gateway credentials: npx tsx examples/ai-sdk.ts
import { generateText, stepCountIs } from "ai";
import { cartiqTools } from "../src/ai.js";
import { CartIQ } from "../src/index.js";

const tools = cartiqTools(new CartIQ(), { only: ["search", "offers"] });
const result = await generateText({
  model: "openai/gpt-4.1-mini",
  tools,
  stopWhen: stepCountIs(4),
  prompt: "Search for a USB-C charger and check the offers for one match. Cite its SKU.",
});

console.log(result.text);
