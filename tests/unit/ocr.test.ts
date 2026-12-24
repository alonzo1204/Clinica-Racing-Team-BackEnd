import { describe, expect, it, vi } from "vitest";
import {
  paycapStandby,
  TestProvider,
} from "../../src/modules/providers/provider.js";
import { parseTsv, tesseract } from "../../src/modules/ocr/engine.js";
import { parse } from "../../src/modules/ocr/parse.js";
const lines = (...text: string[]) =>
  text.map((t) => ({ text: t, confidence: 90 }));
describe("MP15 receipt parsing", () => {
  it("extracts exact candidates and keeps only the destination tail", () => {
    const r = parse(
      lines(
        "Plin BCP",
        "S/ 1,234.5",
        "Código de operación",
        "00987654",
        "3 de marzo de 2030 12:05 a. m.",
        "a *** 123",
      ),
    );
    expect(r.status).toBe("COMPLETED");
    expect(
      Object.fromEntries(
        Object.entries(r.fields).map(([k, v]) => [k, v.value]),
      ),
    ).toEqual({
      channel: "PLIN",
      institution: "BCP",
      amount: "1234.50",
      currency: "PEN",
      reference: "00987654",
      date: "2030-03-03",
      time: "00:05",
      destination: "***123",
    });
  });
  it("reports unreadable, incomplete and conflicting evidence", () => {
    expect(parse([]).status).toBe("UNREADABLE");
    expect(parse([{ text: "S/ 2.00", confidence: 10 }]).status).toBe(
      "UNREADABLE",
    );
    expect(parse(lines("S/ 2.00")).status).toBe("INCOMPLETE");
    expect(parse(lines("S/ 2.00", "S/ 3.00", "Operación 123456")).status).toBe(
      "CONFLICTING",
    );
  });
  it("reads engine output and refuses a relative binary", () => {
    const row = (word: number, confidence: number, text: string) =>
      [5, 1, 1, 1, 1, word, 0, 0, 1, 1, confidence, text].join("\t");
    expect(
      parseTsv(["header", row(1, 96, "S/"), row(2, 80, "5.00")].join("\n")),
    ).toEqual([{ text: "S/ 5.00", confidence: 80 }]);
    expect(() => tesseract("tesseract")).toThrow();
  });
});
describe("MP15 provider boundary", () => {
  it("keeps PayCap on standby and rejects replayed or altered test events", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(paycapStandby.health()).toBe("DISABLED");
    expect(paycapStandby.capabilities).toEqual([]);
    expect(paycapStandby.lookup).toBeUndefined();
    expect(() => paycapStandby.receive({}, Buffer.from("{}"))).toThrow();
    const provider = new TestProvider("synthetic-secret");
    const raw = Buffer.from("{}");
    const signed = (age: number, body = raw) => {
      const at = String(Date.now() - age);
      return {
        "x-test-timestamp": at,
        "x-test-signature": provider.sign(at, body),
      };
    };
    expect(() => provider.receive(signed(20 * 60000), raw)).toThrow(
      "Unauthorized",
    );
    expect(() => provider.receive(signed(0, Buffer.from("[]")), raw)).toThrow(
      "Unauthorized",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
