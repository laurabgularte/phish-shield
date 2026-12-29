import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateURLHeuristics } from "../scripts/heuristics.js";

const score = (url) => evaluateURLHeuristics(url).score;

test("golpes típicos são alto risco", () => {
  for (const url of [
    "https://paypal.com.seguro-cliente.xyz",
    "https://xn--pypal-4ve.com",
    "https://paypa1.com",
    "https://nubank-login.com",
  ]) assert.ok(score(url) >= 70, `${url}: ${score(url)}`);
});

test("sites legítimos não são acusados", () => {
  for (const url of [
    "https://gitlab.com",
    "https://fb.com.br",
    "https://google.com.br",
    "https://www.paypal.com",
    "https://uol.com.br",
  ]) assert.ok(score(url) < 40, `${url}: ${score(url)}`);
});
