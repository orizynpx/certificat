import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertOwnership,
  assertStorageKeyOwnership,
  AuthError,
} from "@/server/auth-guard";

async function collectFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("Server-side ownership enforcement & storage isolation (Principle II, T031)", () => {
  it("allows matching owner and rejects cross-tenant ownership with 403", () => {
    assert.doesNotThrow(() => assertOwnership("user-a", "user-a"));
    assert.throws(
      () => assertOwnership("user-a", "user-b"),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );
  });

  it("enforces per-user ownership, category allowlisting, and traversal protection on storage keys", () => {
    const resolved = assertStorageKeyOwnership(
      "backgrounds/user-a/template.png",
      "user-a",
      ["backgrounds"],
    );
    assert.ok(resolved.endsWith(path.join("backgrounds", "user-a", "template.png")));

    // Cross-tenant access MUST be rejected (403)
    assert.throws(
      () =>
        assertStorageKeyOwnership(
          "backgrounds/user-a/template.png",
          "user-b",
          ["backgrounds"],
        ),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );

    // Wrong category MUST be rejected (403)
    assert.throws(
      () =>
        assertStorageKeyOwnership("exports/user-a/archive.zip", "user-a", [
          "assets",
        ]),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );

    // Directory traversal attempting to escape user-b into user-a MUST be rejected
    assert.throws(
      () =>
        assertStorageKeyOwnership(
          "backgrounds/user-b/../../backgrounds/user-a/template.png",
          "user-b",
          ["backgrounds"],
        ),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );
    assert.throws(
      () =>
        assertStorageKeyOwnership(
          "backgrounds/user-b/../user-a/template.png",
          "user-b",
          ["backgrounds"],
        ),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );

    // Null bytes and malformed keys MUST be rejected
    assert.throws(
      () =>
        assertStorageKeyOwnership("backgrounds/user-a/bad\0.png", "user-a"),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );
    assert.throws(
      () => assertStorageKeyOwnership("backgrounds/only-one-segment", "user-a"),
      (err: unknown) => err instanceof AuthError && err.statusCode === 403,
    );
  });

  it("verifies every API route handler (excluding Better Auth) invokes server-side auth/ownership guards", async () => {
    const apiRoot = path.resolve(process.cwd(), "src", "app", "api");
    const routeFiles = (await collectFiles(apiRoot)).filter(
      (file) =>
        path.basename(file) === "route.ts" &&
        !file.includes(`${path.sep}auth${path.sep}`),
    );

    assert.ok(routeFiles.length > 0, "Expected at least one API route handler");

    const authGuardMarkers = [
      "requireAuth",
      "requireOwnedDesign",
      "requireOwnedCustomFont",
      "requireOwnedImageAsset",
      "requireOwnedExportJob",
      "autoSaveDesignAction",
      "deleteDesignAction",
      "startBulkExportAction",
      "abortExportJobAction",
      "getExportJobStatusAction",
      "renderSingleDesign",
      "uploadCustomFontAction",
      "listCustomFontsAction",
      "deleteCustomFontAction",
    ];

    for (const file of routeFiles) {
      const source = await fs.readFile(file, "utf8");
      const hasGuard = authGuardMarkers.some((marker) =>
        source.includes(marker),
      );
      assert.ok(
        hasGuard,
        `API route ${path.relative(process.cwd(), file)} does not enforce server-side authentication/ownership.`,
      );
    }
  });

  it("verifies every 'use server' action file derives identity server-side and never exports userId-taking actions", async () => {
    const actionsRoot = path.resolve(process.cwd(), "src", "server", "actions");
    const actionFiles = await collectFiles(actionsRoot);
    assert.ok(actionFiles.length > 0);

    for (const file of actionFiles) {
      const source = await fs.readFile(file, "utf8");
      assert.ok(
        source.includes("requireAuth") ||
          source.includes("requireOwnedDesign") ||
          source.includes("requireOwnedExportJob") ||
          source.includes("requireOwnedCustomFont"),
        `Server action file ${path.relative(process.cwd(), file)} must enforce auth/ownership.`,
      );

      // Ensure no exported async function accepts `userId` directly as an argument
      const exportedFnRegex = /export\s+async\s+function\s+\w+\s*\(([^)]*)\)/g;
      for (const match of source.matchAll(exportedFnRegex)) {
        const params = match[1] ?? "";
        assert.equal(
          /\buserId\b/.test(params),
          false,
          `Exported Server Action in ${path.relative(process.cwd(), file)} must not accept a client-supplied userId parameter: ${match[0]}`,
        );
      }
    }
  });
});
