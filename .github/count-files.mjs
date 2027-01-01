import { readdirSync } from "node:fs";
import { join } from "node:path";

export function countFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).reduce(
    (count, entry) =>
      count + (entry.isDirectory() ? countFiles(join(directory, entry.name)) : 1),
    0,
  );
}
