import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import * as schemaModule from "@/db/schema";

describe("Image asset upload API contract & privacy invariants (002 Phase 5, T020)", () => {
  const routePath = path.resolve(
    process.cwd(),
    "src",
    "app",
    "api",
    "designs",
    "[id]",
    "image-assets",
    "route.ts",
  );

  it("enforces authentication, design ownership, byte/sharp validation, private storage path, and partial-file cleanup", async () => {
    const source = await fs.readFile(routePath, "utf8");

    assert.ok(source.includes("requireAuth"), "Route must call requireAuth");
    assert.ok(
      source.includes("requireOwnedDesign"),
      "Route must verify design ownership with requireOwnedDesign",
    );
    assert.ok(
      source.includes("validateImageUpload"),
      "Route must validate bytes/MIME/extension via validateImageUpload",
    );
    assert.ok(source.includes("sharp"), "Route must decode dimensions via sharp");
    assert.ok(
      source.includes('resolveStoragePath("assets", session.user.id'),
      "Route must write only under assets/<userId>/...",
    );
    assert.ok(
      source.includes("fs.unlink(writtenFilePath)"),
      "Route must unlink partial file on failure",
    );
  });

  it("exposes no GET/list reusable cross-design image library endpoint", async () => {
    const source = await fs.readFile(routePath, "utf8");
    assert.equal(
      /export\s+async\s+function\s+GET\b/.test(source),
      false,
      "Design image-assets route must not expose a GET reusable library endpoint",
    );
  });

  it("keeps database schema free of recipient or dataset tables", () => {
    const tables = Object.keys(schemaModule.schema);
    assert.equal(tables.includes("recipients"), false);
    assert.equal(tables.includes("datasets"), false);
  });
});
