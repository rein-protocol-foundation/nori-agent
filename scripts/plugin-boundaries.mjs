// Plugin source boundaries. A plugin may use its own files, public SDK and npm packages, and the
// shared workspace packages under packages/ through their declared package exports. It may not
// import another plugin's source (by relative path or by that plugin's package name) or read
// another plugin's configuration entry; shared logic and the documented read-only config resolvers
// live in packages/ instead.
//
// This is a static source scan, not a type checker. It sees string-literal specifiers (static and
// dynamic import, export-from, require, interpolation-free template literals and
// `new URL('…', import.meta.url)`) and literal `plugins.entries['<id>']` reads. A specifier or entry
// key computed at runtime, or an entry reached by destructuring, is not seen; reviewers still own
// those. Plugin ids contain hyphens, so dot access (`entries.rein-x`) cannot name another plugin.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = /\.(?:[cm]?js|[cm]?ts)$/;
const SPECIFIERS = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1/g, // import … from '…' / export … from '…'
  /\bimport\s*(['"])([^'"]+)\1/g, // side-effect import '…'
  /\b(?:import|require)\s*\(\s*(['"`])([^'"`$]+)\1\s*\)/g, // import('…'), require('…'), import(`…`)
  /\bnew\s+URL\s*\(\s*(['"`])([^'"`$]+)\1\s*,\s*import\.meta\.url\s*\)/g, // new URL('…', import.meta.url)
];
// `plugins.entries['id']`, `plugins?.entries?.["id"]` and the like on a host config.
const ENTRY_READ = /\bplugins\s*\??\.\s*entries\s*(?:\?\.)?\s*\[\s*(['"`])([^'"`$]+)\1\s*\]/g;

function sourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (entry.isFile() && SOURCE.test(entry.name)) files.push(path);
  }
  return files;
}

function* specifiers(text) {
  for (const pattern of SPECIFIERS) for (const match of text.matchAll(pattern)) yield { specifier: match[2], index: match.index };
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const inside = (path, directory) => path === directory || path.startsWith(directory + sep);
const readJson = path => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
const packageNameOf = specifier => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const declaredDependencies = pkg => new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }));
const directories = path => existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory()) : [];

/** Every boundary violation under `root`, as `{ file, line, rule, detail }` with repo-relative paths. */
export function findPluginBoundaryViolations(root) {
  const violations = [];
  const pluginsDir = resolve(root, 'plugins');
  const packagesDir = resolve(root, 'packages');
  const workspacePackages = new Map();
  for (const entry of directories(packagesDir)) {
    const name = readJson(join(packagesDir, entry.name, 'package.json')).name;
    if (name) workspacePackages.set(name, join(packagesDir, entry.name));
  }
  const plugins = directories(pluginsDir).map(entry => {
    const dir = join(pluginsDir, entry.name);
    const pkg = readJson(join(dir, 'package.json'));
    return { name: entry.name, dir, pkg, id: readJson(join(dir, 'openclaw.plugin.json')).id ?? entry.name };
  });
  const pluginPackages = new Map(plugins.filter(plugin => plugin.pkg.name).map(plugin => [plugin.pkg.name, plugin.dir]));
  const report = (file, text, index, rule, detail) =>
    violations.push({ file: relative(root, file), line: lineOf(text, index), rule, detail });

  for (const plugin of plugins) {
    const declared = declaredDependencies(plugin.pkg);
    for (const file of sourceFiles(plugin.dir)) {
      const text = readFileSync(file, 'utf8');
      for (const { specifier, index } of specifiers(text)) {
        if (specifier.startsWith('.')) {
          const target = resolve(dirname(file), specifier);
          if (inside(target, pluginsDir) && !inside(target, plugin.dir))
            report(file, text, index, 'cross-plugin-import', `${specifier} reaches another plugin's source; move shared code to packages/`);
          else if (inside(target, packagesDir))
            report(file, text, index, 'package-relative-import', `${specifier} bypasses the package exports; import the package by name`);
          continue;
        }
        const name = packageNameOf(specifier);
        if (pluginPackages.has(name) && pluginPackages.get(name) !== plugin.dir)
          report(file, text, index, 'cross-plugin-import', `${specifier} imports another plugin's package; move shared code to packages/`);
        else if (workspacePackages.has(name) && !declared.has(name))
          report(file, text, index, 'undeclared-workspace-package', `${name} is not a dependency in plugins/${plugin.name}/package.json`);
      }
      for (const match of text.matchAll(ENTRY_READ)) {
        if (match[2] !== plugin.id)
          report(file, text, match.index, 'cross-plugin-config', `reads plugin entry '${match[2]}'; resolve shared configuration through a packages/ resolver`);
      }
    }
  }
  for (const [packageName, packageDir] of workspacePackages) {
    const declared = declaredDependencies(readJson(join(packageDir, 'package.json')));
    for (const file of sourceFiles(packageDir)) {
      const text = readFileSync(file, 'utf8');
      for (const { specifier, index } of specifiers(text)) {
        if (specifier.startsWith('.')) {
          if (!inside(resolve(dirname(file), specifier), packageDir))
            report(file, text, index, 'package-escape-import', `${specifier} leaves the package; packages depend only on other packages by name`);
          continue;
        }
        const name = packageNameOf(specifier);
        if (pluginPackages.has(name))
          report(file, text, index, 'package-escape-import', `${specifier} imports a plugin; packages never depend on plugins`);
        else if (workspacePackages.has(name) && name !== packageName && !declared.has(name))
          report(file, text, index, 'undeclared-workspace-package', `${name} is not a dependency of ${packageName}`);
      }
    }
  }
  return violations;
}

export function formatViolations(violations) {
  return violations.map(v => `${v.file}:${v.line} [${v.rule}] ${v.detail}`).join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = findPluginBoundaryViolations(fileURLToPath(new URL('../', import.meta.url)));
  if (violations.length) {
    console.error(formatViolations(violations));
    process.exit(1);
  }
  console.log('Plugin boundaries OK');
}
