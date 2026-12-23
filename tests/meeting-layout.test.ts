import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { bestTileWidth } from "../src/ui/meetings/gallery-layout";

describe("Mosaïque de réunion", () => {
  it("une personne : la vignette 16:9 tient entière, limitée par la hauteur", () => {
    assert.equal(bestTileWidth(1, 1600, 800), Math.floor(800 * (16 / 9)));
  });

  it("une personne dans un espace étroit : limitée par la largeur", () => {
    assert.equal(bestTileWidth(1, 360, 700), 360);
  });

  it("deux personnes : côte à côte en paysage, empilées en portrait", () => {
    assert.equal(bestTileWidth(2, 1600, 800), 796);
    assert.ok(bestTileWidth(2, 360, 700) >= 354);
  });

  it("les vignettes ne débordent jamais de l'espace disponible", () => {
    for (const [width, height] of [[1600, 800], [1280, 600], [360, 640], [800, 300]]) {
      for (let count = 1; count <= 8; count++) {
        const tile = bestTileWidth(count, width, height);
        const cols = Math.max(1, Math.floor((width + 8) / (tile + 8)));
        const rows = Math.ceil(count / cols);
        assert.ok(rows * Math.floor(tile * (9 / 16)) + (rows - 1) * 8 <= height, `${count} dans ${width}x${height}`);
      }
    }
  });
});
