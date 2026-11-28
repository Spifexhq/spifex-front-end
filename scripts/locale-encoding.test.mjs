import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = "src/lib/i18n/locales";
const languages = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const corruption = /\?\?|[A-Za-zÀ-ÿ]\?[A-Za-zÀ-ÿ]|\?[A-Za-zÀ-ÿ]|\?\s+[a-zà-ÿ]|\uFFFD/u;
// UTF-8 text that was decoded as Latin-1/Windows-1252: accented Portuguese or
// German letters become two characters and smart quotes become three.
// Legitimate localized words never start with "Ã", "Â" or "â" followed by a
// non-ASCII character.
const mojibake = /(?:[\u00C3\u00C2][^\x00-\x7F]|\u00E2\u20AC|\u00C3\u201A|\u00C3\u0192|\u00EF\u00BF\u00BD)/u;

function inspect(value, keyPath, failures) {
  if (typeof value === "string") {
    if (corruption.test(value)) failures.push(`${keyPath}: ${value}`);
    if (mojibake.test(value)) failures.push(`${keyPath}: mojibake: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => inspect(item, `${keyPath}[${index}]`, failures));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      inspect(item, keyPath ? `${keyPath}.${key}` : key, failures);
    }
  }
}

test("localized copy has no replacement-character corruption", () => {
  const failures = [];
  for (const language of languages) {
    const directory = path.join(root, language);
    for (const file of fs.readdirSync(directory)) {
      if (!file.endsWith(".json")) continue;
      const document = JSON.parse(fs.readFileSync(path.join(directory, file), "utf8"));
      inspect(document, `${language}/${file}`, failures);
    }
  }
  assert.deepEqual(failures, []);
});
