import { readFile } from "node:fs/promises";
import { evaluateWeakAreaCases } from "../src/services/weakAreaEvaluation.js";

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("Usage: node scripts/evaluate-weak-areas.js <paired-assessments.json>");
  process.exitCode = 2;
} else {
  try {
    const document = JSON.parse(await readFile(inputPath, "utf8"));
    if (!document || typeof document !== "object" || Array.isArray(document) || Object.keys(document).some((key) => !["cases", "options"].includes(key))) {
      throw new TypeError("Input may contain only cases and optional evaluation options; remove identifiers and other fields.");
    }
    if (document.options && Object.keys(document.options).some((key) => !["weakThreshold", "minimumPredictedAnswers", "minimumReferenceAnswers"].includes(key))) {
      throw new TypeError("Unknown evaluation option.");
    }
    const metrics = evaluateWeakAreaCases(document.cases, document.options);
    process.stdout.write(`${JSON.stringify(metrics, null, 2)}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
