// Read-only structural check of registered pages and literal navigation targets.
// Dynamic cloud-configured ad targets and native navigation still require separate checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = 'miniprogram';
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const routes = new Set([...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))]);
const tabRoutes = new Set((app.tabBar?.list || []).map(item => item.pagePath));
const catalog = require('../../../miniprogram/utils/service-catalog');
const bad = [];
const files = [];
function walk(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(js|wxml)$/.test(file)) files.push(file);
  }
}
walk(root);
for (const route of routes) {
  for (const ext of ['js', 'wxml']) {
    if (!fs.existsSync(path.join(root, route + '.' + ext))) bad.push({ route, missing: ext });
  }
}
let literalLinks = 0;
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const links = /\burl\s*[:=]\s*['"](\/[^'"\s]+)['"]/g;
  for (const match of source.matchAll(links)) {
    const target = match[1].split(/[?#]/)[0].slice(1);
    literalLinks++;
    if (!routes.has(target)) bad.push({ file, target, kind: 'literal-link' });
    const before = source.slice(Math.max(0, match.index - 35), match.index);
    if (/switchTab\s*\(\s*\{\s*$/.test(before) && !tabRoutes.has(target))
      bad.push({ file, target, kind: 'switch-tab' });
  }
}
for (const item of catalog) {
  if (!item.url) {
    if (item.code !== 'federation') bad.push({ code: item.code, kind: 'missing-catalog-route' });
    continue;
  }
  const target = item.url.split(/[?#]/)[0].slice(1);
  if (!routes.has(target)) bad.push({ code: item.code, target, kind: 'catalog-route' });
  if (item.tab && !tabRoutes.has(target)) bad.push({ code: item.code, target, kind: 'catalog-tab' });
}
const home = require('../2026-11-09-remediation/page-fixture.cjs')
  .runtime(async () => { throw Error('route scan does not call cloud'); })
  .instance('miniprogram/pages/index/index.js');
for (const item of home.data.services) {
  const target = 'pages/service/' + item.code;
  if (!routes.has(target)) bad.push({ code: item.code, target, kind: 'core-service' });
}
assert.equal(routes.size, 69);
assert.equal(catalog.length, 19);
assert(literalLinks >= 100);
assert.deepEqual(bad, []);
console.log(JSON.stringify({ pages: routes.size, tabPages: tabRoutes.size,
  literalLinks, catalogLinks: catalog.length - 1,
  coreServiceLinks: home.data.services.length, invalid: bad }, null, 2));
