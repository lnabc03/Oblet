import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUserDirectoryInput } from "../src/user-path.ts";

test("desktop paths stay opaque so POSIX backslashes and quotes reach Rust unchanged", () => {
  const input = '  "/Users/demo/A \\ B"  ';
  assert.equal(normalizeUserDirectoryInput(input, false), input);
  assert.equal(normalizeUserDirectoryInput("C:\\Notes\\Draft", false), "C:\\Notes\\Draft");
});

test("Android shared-storage aliases resolve to the real storage root", () => {
  for (const input of [
    "内部存储/Documents",
    "内部共享存储空间/Documents",
    "手机存储/Documents",
    "本机/Documents",
  ]) {
    assert.equal(
      normalizeUserDirectoryInput(input, true),
      "/storage/emulated/0/Documents"
    );
  }
  assert.equal(
    normalizeUserDirectoryInput("sdcard/Notes", true),
    "/storage/emulated/0/Notes"
  );
});

test("Android relative paths, quotes, separators and trailing slashes remain compatible", () => {
  assert.equal(
    normalizeUserDirectoryInput("  'Documents\\My Notes\\'  ", true),
    "/storage/emulated/0/Documents/My Notes"
  );
  assert.equal(normalizeUserDirectoryInput("/", true), "/");
  assert.equal(normalizeUserDirectoryInput(" '' ", true), "");
});
