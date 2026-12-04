import { assertEquals, assertThrows } from "https://deno.land/std@0.190.0/testing/asserts.ts";
import {
  homepageVideoCanComplete,
  homepageVideoReachedHalf,
  parseHomepageVideoProgress,
} from "./homepage-analytics.ts";

Deno.test("marca 50% somente quando metade da duração foi alcançada", () => {
  assertEquals(homepageVideoReachedHalf(49.99, 100), false);
  assertEquals(homepageVideoReachedHalf(50, 100), true);
});

Deno.test("conclusão exige evento de fim e pelo menos 95% da posição", () => {
  assertEquals(homepageVideoCanComplete(100, 100, false), false);
  assertEquals(homepageVideoCanComplete(94.99, 100, true), false);
  assertEquals(homepageVideoCanComplete(95, 100, true), true);
});

Deno.test("limita posição à duração sem aceitar valores inválidos", () => {
  assertEquals(parseHomepageVideoProgress({ positionSeconds: 120, durationSeconds: 100, completed: true }), {
    positionSeconds: 100,
    durationSeconds: 100,
    completed: true,
  });
  assertThrows(() => parseHomepageVideoProgress({ positionSeconds: -1, durationSeconds: 100 }));
  assertThrows(() => parseHomepageVideoProgress({ positionSeconds: 1, durationSeconds: 0 }));
  assertThrows(() => parseHomepageVideoProgress({ positionSeconds: 1, durationSeconds: 90000 }));
});
