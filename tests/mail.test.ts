import { describe, expect, it } from "vitest";
import { parseRecipients } from "../src/mail/outlook";

describe("parseRecipients", () => {
  it("reads plain and named addresses", () => {
    expect(parseRecipients('a@x.com, "Dana Levi" <dana@y.ac.il>; b@z.org')).toEqual([
      { name: "", address: "a@x.com" }, { name: "Dana Levi", address: "dana@y.ac.il" }, { name: "", address: "b@z.org" },
    ]);
  });
  it("rejects something that is not an address", () => {
    expect(() => parseRecipients("dana")).toThrow("BAD_ADDRESS:dana");
    expect(parseRecipients(" , ")).toEqual([]);
  });
});
