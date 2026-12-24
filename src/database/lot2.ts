import { readFileSync } from "node:fs";
import { z } from "zod";
// MP-14 research batch delivered as reviewed data files. Facts only: no prices,
// stock, compatibilities or images are taken from it.
const record = z.object({
  key: z.string(),
  market: z.string().regex(/^[A-Z]{2,6}$/),
  year: z.int().optional(),
  checkedOn: z.iso.date(),
  sourceIds: z.array(z.string()).min(1),
  payload: z.record(z.string(), z.unknown()),
});
export type Record2 = z.infer<typeof record>;
const file = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL("../../data/catalog/mp14/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const batch = (name: string) =>
  z.object({ records: z.array(record) }).parse(file(name)).records;
export function lot2() {
  const sources = new Map(
    z
      .object({
        records: z.array(
          z.object({
            id: z.string(),
            publisher: z.string().max(120),
            url: z.url({ protocol: /^https$/ }),
          }),
        ),
      })
      .parse(file("sources"))
      .records.map((s) => [s.id, s]),
  );
  const source = (r: Record2) => {
    const found = sources.get(r.sourceIds[0]!);
    if (!found) throw Error("Missing source: " + r.key);
    return { source: found.publisher, url: found.url };
  };
  return {
    source,
    brands: [...batch("motorcycle-brands"), ...batch("product-brands")],
    models: batch("motorcycles"),
    products: batch("products"),
  };
}
// Reviewed manufacturer and distributor hosts. Data files cannot extend it.
export const lot2Hosts = [
  "cfmoto.com.pe",
  "motos.honda.com.pe",
  "suzukicycles.com",
  "suzukimotos.pe",
  "www.akrapovic.com",
  "www.alpinestars.com",
  "www.aprilia.com",
  "www.benelli.com",
  "www.betamotor.com",
  "www.bmw-motorrad.com.pe",
  "www.bremboparts.com",
  "www.castrol.com",
  "www.cfmoto.com",
  "www.cfmoto.com.pe",
  "www.dainese.com",
  "www.didchain.com",
  "www.ducati.com",
  "www.dunlopmotorcycletires.com",
  "www.ebcbrakes.com",
  "www.gasgas.com",
  "www.globalbajaj.com",
  "www.globalsuzuki.com",
  "www.harley-davidson.com",
  "www.healtech-electronics.com",
  "www.heromotocorp.com",
  "www.hiflofiltro.com",
  "www.husqvarna-motorcycles.com",
  "www.indianmotorcycle.com",
  "www.jtsprockets.com",
  "www.kawasaki.eu",
  "www.ktm.com",
  "www.liqui-moly.com",
  "www.michelin.com",
  "www.motoguzzi.com",
  "www.motul.com",
  "www.mvagusta.com",
  "www.ngk.com",
  "www.ohlins.com",
  "www.pirelli.com",
  "www.royalenfield.com",
  "www.shoei-europe.com",
  "www.supersprox.com",
  "www.triumphmotorcycles.co.uk",
  "www.tvsmotor.com",
  "www.vogeglobal.com",
  "www.yamaha-motor.com.pe",
  "www.yamaha-motor.eu",
  "www.yuasabatteries.com",
  "www.zontes.com",
];
