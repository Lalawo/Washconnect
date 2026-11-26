import assert from "node:assert/strict";
import { test } from "node:test";
import { isGoogleMapsUrl } from "./googleMapsUrlPolicy.ts";

test("accepts https Google Maps links and share links", () => {
  assert.equal(isGoogleMapsUrl("https://www.google.com/maps/place/Ha+Noi"), true);
  assert.equal(isGoogleMapsUrl("https://maps.google.com/?q=21.03,105.85"), true);
  assert.equal(isGoogleMapsUrl("https://maps.app.goo.gl/AbCdEf"), true);
  assert.equal(isGoogleMapsUrl("https://goo.gl/maps/AbCdEf"), true);
});

test("rejects non-map urls and unsafe Google links", () => {
  assert.equal(isGoogleMapsUrl("https://google.com/search?q=wash"), false);
  assert.equal(isGoogleMapsUrl("http://maps.google.com/?q=wash"), false);
  assert.equal(isGoogleMapsUrl("https://google.com.attacker.example/maps"), false);
  assert.equal(isGoogleMapsUrl("https://user@maps.google.com/maps"), false);
  assert.equal(isGoogleMapsUrl("not-a-url"), false);
});
