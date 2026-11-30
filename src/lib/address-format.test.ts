import assert from "node:assert/strict";
import { test } from "node:test";

import { formatAddress, parseAddressFormat } from "./address-format";

const address = "8BouLrRboH5N8LEH7NydwmMR1LQk6npndhoCpLumkD37";

test("addresses render in the selected format", () => {
  assert.equal(formatAddress(address, "base58"), address);
  assert.equal(formatAddress(address, "strkey"), "ZBVMNJR3VNGN2G4FAVQKPDXAA5Q5IB5JJUUKZWHPNDXOZIEXABYWEI24");
});

test("unknown cookie values select base58", () => {
  assert.equal(parseAddressFormat("strkey"), "strkey");
  assert.equal(parseAddressFormat("base58"), "base58");
  assert.equal(parseAddressFormat(undefined), "base58");
  assert.equal(parseAddressFormat("STRKEY"), "base58");
});
