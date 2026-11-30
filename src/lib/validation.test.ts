import assert from "node:assert/strict";
import { test } from "node:test";
import { addressFromBase58, addressToStrkey } from "@thruputchain/client";

import { isTransactionHash, normalizeTransactionHash, parseContractAddress } from "./validation";

test("identifier validation preserves case and leading zero bytes", () => {
  const address = "CktRuQ2mttgRGkXJtyksdKHjUdc2C4TgDzyB98oEzy8";
  for (const value of [address, "11111111111111111111111111111111", "11111111111111111111111111111112"]) {
    assert.equal(parseContractAddress(` ${value} `), value);
    assert.equal(isTransactionHash(value), true);
    assert.equal(normalizeTransactionHash(` ${value} `), value);
  }
  const otherAddress = address.replace("Ckt", "ckt");
  assert.equal(parseContractAddress(otherAddress), otherAddress);
  assert.notDeepEqual(addressFromBase58(address), addressFromBase58(otherAddress));
  for (const invalid of ["", "0OIl", "1".repeat(31), "1".repeat(33), `0x${"ab".repeat(32)}`]) {
    assert.equal(parseContractAddress(invalid), undefined);
    assert.equal(isTransactionHash(invalid), false);
  }
});

test("address parsing accepts a Z StrKey and returns the base58 form", () => {
  const address = "8BouLrRboH5N8LEH7NydwmMR1LQk6npndhoCpLumkD37";
  const strkey = addressToStrkey(addressFromBase58(address));
  assert.equal(strkey, "ZBVMNJR3VNGN2G4FAVQKPDXAA5Q5IB5JJUUKZWHPNDXOZIEXABYWEI24");
  assert.equal(parseContractAddress(` ${strkey} `), address);
  assert.equal(isTransactionHash(strkey), false);
  for (const invalid of [strkey.toLowerCase(), `G${strkey.slice(1)}`, `${strkey.slice(0, -1)}A`]) {
    assert.equal(parseContractAddress(invalid), undefined);
  }
});
