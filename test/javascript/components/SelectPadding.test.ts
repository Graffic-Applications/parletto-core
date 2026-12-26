import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

// application.css gives every <select> a right padding with our chevron in
// it. A px-* or pr-* utility on a select overrides that padding, and the text
// and arrow run into the right edge again (PCORE-775).
const root = join(__dirname, "../../../app/javascript");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx|jsx)$/.test(name) ? [path] : [];
  });

// The class string of each <select>: inline, or the constant it names
const selectClasses = (source: string) =>
  [...source.matchAll(/<select\b[\s\S]*?className=\{?([^\n]+)/g)].map(
    ([, value]) => {
      const constant = value.match(/^(\w+)\}/)?.[1];
      if (!constant) return value;
      const declared = source.match(
        new RegExp(`const ${constant}\\s*=\\s*\\n?\\s*("[^"]*")`),
      );
      return declared?.[1] ?? value;
    },
  );

describe("<select> pickers", () => {
  const files = sourceFiles(root).filter((path) =>
    readFileSync(path, "utf8").includes("<select"),
  );

  it("finds the app's selects", () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it.each(files.map((path) => [path.slice(root.length + 1), path]))(
    "%s leaves the chevron's right padding alone",
    (_name, path) => {
      const classes = selectClasses(readFileSync(path, "utf8"));
      expect(classes.length).toBeGreaterThan(0);
      for (const value of classes) {
        expect(value).not.toMatch(/(^|[\s"'`:])(px|pr|pe)-/);
      }
    },
  );
});
