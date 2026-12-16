// Finds which Gemini Flash models this API key can use for structured JSON output.
// Usage: node --env-file=.env.local scripts/check-gemini.mjs
import { GoogleGenAI } from "@google/genai";

const models = (process.argv[2] || "gemini-3.8-flash,gemini-3.5-flash,gemini-flash-latest,gemini-3-flash-preview,gemini-3.5-flash-lite").split(",");
for (const apiVersion of ["v1beta", "v1"]) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion } });
  for (const model of models) {
    try {
      const r = await ai.models.generateContent({
        model,
        contents: "Return JSON with ok=true",
        config: { responseMimeType: "application/json", responseJsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } },
      });
      console.log(`${apiVersion} ${model}: OK → ${r.text?.trim().slice(0, 40)} (tokens in ${r.usageMetadata?.promptTokenCount}, out ${r.usageMetadata?.candidatesTokenCount})`);
    } catch (e) {
      console.log(`${apiVersion} ${model}: FAIL → ${String(e.message).replace(/\s+/g, " ").slice(0, 150)}`);
    }
  }
}
