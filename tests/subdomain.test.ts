import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSubdomain, siteUrl, slugifyName, subdomainProblem, validSubdomain } from "../lib/subdomain";

test("names must be 3-40 lowercase letters, digits or inner hyphens and not reserved", () => {
  for (const ok of ["abc", "ali-bakery", "shop24", "a1b"]) assert.ok(validSubdomain(ok), ok);
  for (const bad of ["ab", "-abc", "abc-", "ab--c", "ABC", "my_shop", "www", "api", "a".repeat(41), "my shop", "a.b"]) {
    assert.ok(!validSubdomain(bad), bad);
  }
  assert.equal(subdomainProblem("ab"), "Use at least 3 characters.");
  assert.equal(subdomainProblem("www"), "That name is reserved.");
  assert.equal(subdomainProblem("harbor-coffee"), "");
});

test("project names become suggested subdomains", () => {
  assert.equal(slugifyName("Harbor Coffee!"), "harbor-coffee");
  assert.equal(slugifyName("  Café  Déjà Vu "), "cafe-deja-vu");
  assert.equal(slugifyName("A"), "");
  assert.equal(slugifyName("دندان"), "");
  assert.ok(slugifyName("x".repeat(80)).length <= 40);
});

test("the subdomain is read from the host, ignoring ports and the bare domain", () => {
  assert.equal(parseSubdomain("ali-bakery.nocodetool.app", "nocodetool.app"), "ali-bakery");
  assert.equal(parseSubdomain("Ali-Bakery.NoCodeTool.app", "nocodetool.app"), "ali-bakery");
  assert.equal(parseSubdomain("ali.localhost:3000", "localhost:3000"), "ali");
  assert.equal(parseSubdomain("nocodetool.app", "nocodetool.app"), null);
  assert.equal(parseSubdomain("www.nocodetool.app", "nocodetool.app"), null);
  assert.equal(parseSubdomain("a.b.nocodetool.app", "nocodetool.app"), null);
  assert.equal(parseSubdomain("ali.evil.com", "nocodetool.app"), null);
  assert.equal(parseSubdomain("evilnocodetool.app", "nocodetool.app"), null);
  assert.equal(parseSubdomain("ali.nocodetool.app", undefined), null);
});

test("site urls use https except on localhost", () => {
  assert.equal(siteUrl("ali", "nocodetool.app"), "https://ali.nocodetool.app");
  assert.equal(siteUrl("ali", "localhost:3000"), "http://ali.localhost:3000");
});
