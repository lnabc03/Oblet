import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeFrontmatterNewlines,
  tuneSerialization,
} from "../src/editor/frontmatter.ts";

const configuredSerialization = () => {
  let options;
  tuneSerialization({
    set() {},
    update(_key, transform) {
      options = transform({});
    },
  });
  assert.ok(options);
  return options;
};

test("CRLF frontmatter is normalized only inside the editor model", () => {
  assert.equal(
    normalizeFrontmatterNewlines("title: Oblet\r\ntags: [macos]\r\n"),
    "title: Oblet\ntags: [macos]\n",
  );
  assert.equal(normalizeFrontmatterNewlines("title: Oblet\n"), "title: Oblet\n");
});

test("v0.4.2 Obsidian syntax survives the configured text serializer", () => {
  const options = configuredSerialization();
  const serializeEscaped = (escaped, before = "", after = "") =>
    options.handlers.text(
      { type: "text", value: "unused" },
      undefined,
      { safe: () => escaped, stack: [] },
      { before, after },
    );

  assert.equal(serializeEscaped("\\[!note] Callout"), "[!note] Callout");
  assert.equal(serializeEscaped("\\==highlight=="), "==highlight==");
  assert.equal(serializeEscaped("hello\\_world"), "hello_world");
  assert.equal(serializeEscaped("\\_emphasis\\_"), "\\_emphasis\\_");
  assert.equal(serializeEscaped("\\[\\[note]]"), "[[note]]");
  assert.equal(serializeEscaped("\\#tag"), "#tag");
  assert.equal(serializeEscaped("AT&T\\&D"), "AT&T&D");
  assert.equal(serializeEscaped("\\&amp;"), "\\&amp;");
});

test("bare links, plain hard breaks, and tight lists retain v0.4.2 output", () => {
  const options = configuredSerialization();
  const bare = options.handlers.link(
    {
      type: "link",
      url: "https://example.com/path",
      title: null,
      children: [{ type: "text", value: "https://example.com/path" }],
    },
    undefined,
    {},
    {},
  );

  assert.equal(bare, "https://example.com/path");
  assert.equal(options.handlers.break(), "\n");
  assert.equal(options.rule, "-");
  assert.equal(options.bullet, "-");
  assert.equal(
    options.join[0]({ type: "listItem" }, { type: "listItem" }, { spread: "false" }),
    0,
  );
  assert.equal(
    options.join[0]({ type: "listItem" }, { type: "listItem" }, { spread: "true" }),
    1,
  );
});
