// Keeps backend/src/fixtures/*.json equal to /fixtures. The backend imports its own copies so a Vercel function built from the backend folder can use them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (url: URL) => JSON.parse(readFileSync(url, "utf8")) as unknown;

describe("fixture copies", () => {
  for (const name of ["report-output.json", "report-output-coaching.json"]) {
    it(`${name} in backend/src/fixtures equals /fixtures/${name}`, () => {
      assert.deepEqual(read(new URL(`./fixtures/${name}`, import.meta.url)), read(new URL(`../../fixtures/${name}`, import.meta.url)));
    });
  }
});
