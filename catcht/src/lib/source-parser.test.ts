import { describe, expect, it } from "vitest";
import { parseVehicleJsonLd } from "./source-parser";

describe("parseVehicleJsonLd", () => {
  it("extracts normalized vehicle fields and photos from public JSON-LD", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Vehicle",
      name: "2019 Honda Civic Si",
      vehicleIdentificationNumber: "2HGFC3A59KH000001",
      mileageFromOdometer: { value: 71000 },
      vehicleTransmission: "6-Speed Manual",
      image: ["https://img.example/1.jpg", "https://img.example/shift.jpg"],
      offers: { price: "18995", priceCurrency: "USD" },
    })}</script>`;
    expect(parseVehicleJsonLd(html)).toMatchObject({
      title: "2019 Honda Civic Si",
      vin: "2HGFC3A59KH000001",
      mileage: 71000,
      price: 18995,
      transmissionClaim: "6-Speed Manual",
    });
  });

  it("reads a page whose text holds two unpaired low surrogates (GHSA-wp8c-jm64-5g84)", () => {
    // parse5 7.0.0 to 8.1.0 decoded the pair to a code point past the last one and threw a RangeError.
    const html = `<p>\uDC00\uDC00</p><script type="application/ld+json">${JSON.stringify({
      "@type": "Vehicle",
      name: "2019 Honda Civic Si",
    })}</script>`;
    expect(parseVehicleJsonLd(html)).toMatchObject({ title: "2019 Honda Civic Si" });
  });

  it("takes the first usable block, past other scripts, a malformed block and another type", () => {
    const html = `<script>{"@type":"Vehicle","name":"not JSON-LD"}</script>
      <div><script type="application/ld+json">{"@type":"Vehicle","name":</script></div>
      <script type="application/ld+json">{"@type":"Organization","name":"The dealer"}</script>
      <section><script id="car" type="Application/LD+JSON">{"@type":"Vehicle","name":"First <b>car</b>"}</script></section>
      <script type="application/ld+json">{"@type":"Vehicle","name":"Second car"}</script>`;
    expect(parseVehicleJsonLd(html)).toMatchObject({ title: "First <b>car</b>" });
    expect(parseVehicleJsonLd("<p>No blocks</p>")).toBeNull();
  });

  it.each([
    // cheerio 1.2.0 with domutils 3.2.2 searched nested tags in quadratic time (GHSA-qx47-vpjg-465w):
    // this 1.2 MB page, a quarter of what listing-fetch.ts accepts, took 9 seconds.
    ["nested 200,000 deep", "<span>".repeat(200_000)],
    ["with 400,000 tags side by side", "<br>".repeat(400_000)],
  ])("reads a page %s without stalling or running out of stack", (_, tags) => {
    const html = `${tags}<script type="application/ld+json">${JSON.stringify({
      "@type": "Vehicle",
      name: "2019 Honda Civic Si",
    })}</script>`;
    const started = performance.now();
    expect(parseVehicleJsonLd(html)).toMatchObject({ title: "2019 Honda Civic Si" });
    expect(performance.now() - started).toBeLessThan(3_000);
  }, 60_000);
});
