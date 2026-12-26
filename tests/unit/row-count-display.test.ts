import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDisplayRowCount } from "@/lib/datasets/row-count-display";

describe("Dataset row count display formatting", () => {
  it("shows exact counts up to 9,999 and compacts larger datasets as 9999+", () => {
    assert.equal(formatDisplayRowCount(0), "0");
    assert.equal(formatDisplayRowCount(1), "1");
    assert.equal(formatDisplayRowCount(9999), "9999");
    assert.equal(formatDisplayRowCount(10000), "9999+");
    assert.equal(formatDisplayRowCount(250000), "9999+");
  });
});
