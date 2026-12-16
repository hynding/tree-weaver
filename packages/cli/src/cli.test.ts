import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import { TREE_WEAVER_PATCH_SCHEMA } from '@tree-weaver/core';
import { run, type CliIO } from './run';

const example = (name: string) => readFileSync(fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url)), 'utf8');

/** An in-memory file system and captured output. */
function memoryIO(files: Record<string, string> = {}, stdin = '') {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    async readFile(path) {
      if (path.endsWith('package.json')) return readFileSync(path, 'utf8');
      if (!(path in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[path];
    },
    async writeFile(path, data) {
      files[path] = data;
    },
    readStdin: async () => stdin,
    stdout: (t) => void out.push(t),
    stderr: (t) => void err.push(t),
  };
  return { io, files, out: () => out.join(''), err: () => err.join('') };
}

async function cli(argv: string[], files: Record<string, string> = {}, stdin = '') {
  const m = memoryIO(files, stdin);
  const code = await run(argv, m.io);
  return { code, files: m.files, out: m.out(), err: m.err() };
}

describe('tree-weaver CLI', () => {
  it('prints help and the version', async () => {
    expect((await cli(['--help'])).out).toContain('Usage: tree-weaver <command>');
    expect((await cli([])).code).toBe(2);
    expect((await cli(['add', '--help'])).out).toContain('--parent');
    expect((await cli(['--version'])).out).toMatch(/^\d+\.\d+\.\d+/);
    const bad = await cli(['grow']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('unknown command "grow"');
  });

  it('creates a tree from a template, with the starter kit, that validates', async () => {
    const r = await cli(['new', 'home.tree.json', '--template', 'landing', '--name', 'Home']);
    expect(r.code).toBe(0);
    const doc = JSON.parse(r.files['home.tree.json']);
    expect(doc.format).toBe('tree-weaver');
    expect(doc.tree.name).toBe('Home');
    expect(doc.kits[0].name).toBe('Weaver Basic');
    expect((await cli(['validate', 'home.tree.json'], r.files)).code).toBe(0);
  });

  it('refuses to replace an existing file without --force', async () => {
    const files = { 'home.json': '{"keep":true}' };
    const r = await cli(['init', 'home.json'], files);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('already exists');
    expect(r.files['home.json']).toBe('{"keep":true}');
    const forced = await cli(['new', 'home.json', '--force'], files);
    expect(forced.code).toBe(0);
    expect(JSON.parse(forced.files['home.json']).format).toBe('tree-weaver');
  });

  it('creates forests in forest formats and lists templates', async () => {
    const r = await cli(['new', 'site.forest.yaml', '--forest', '--bare', '-n', 'Site']);
    expect(r.files['site.forest.yaml']).toMatch(/^forest:/m);
    expect(r.files['site.forest.yaml']).toContain('kits: []');
    const list = await cli(['new', '--list', '--json']);
    expect(JSON.parse(list.out).map((t: { id: string }) => t.id)).toContain('blank');
    const stdout = await cli(['new', '-T', 'drawing', '-f', 'svg']);
    expect(stdout.out).toContain('<svg');
  });

  it('creates a starter forest from the template gallery', async () => {
    const r = await cli(['new', 'site.forest.json', '--starter', 'landing', '-n', 'Fernwood']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('2 trees, 3 components');
    const doc = JSON.parse(r.files['site.forest.json']);
    expect(doc.forest.name).toBe('Fernwood');
    expect(doc.forest.components).toHaveLength(3);
    expect((await cli(['validate', 'site.forest.json'], r.files)).code).toBe(0);
    expect((await cli(['lint', 'site.forest.json'], r.files)).code).toBe(0);
    expect((await cli(['new', 'x.html', '--starter', 'form'])).code).toBe(2);
    expect((await cli(['new', '--starter', 'nope'])).err).toContain('Starters: dashboard, landing, form');
    const list = JSON.parse((await cli(['new', '--list', '--json'])).out);
    expect(list.filter((t: { kind: string }) => t.kind === 'forest').map((t: { id: string }) => t.id)).toEqual(['dashboard', 'landing', 'form']);
  });

  it('validates every example and reports issues with paths and hints', async () => {
    const files = { 'a.json': example('landing-page.tree.json'), 'b.json': example('site.forest.json') };
    const ok = await cli(['validate', 'a.json', 'b.json', '--json'], files);
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.out).valid).toBe(true);

    const bad = await cli(['validate', '-', '--json'], {}, '{ "format": "tree-weaver", "version": 1, "tree": { "root": { "tag": "body", "children": [{ "tag": "script" }] } } }');
    expect(bad.code).toBe(1);
    const report = JSON.parse(bad.out);
    expect(report.valid).toBe(false);
    expect(report.files[0].errors[0]).toMatchObject({ path: 'tree.root.children[0].tag' });
    expect(report.files[0].errors[0].hint).toBeTruthy();

    const human = await cli(['validate', 'x.json'], { 'x.json': '{ "tree": ' });
    expect(human.code).toBe(1);
    expect(human.out).toContain('INVALID x.json');
  });

  it('treats warnings as errors with --strict', async () => {
    const files = { 't.json': '{ "tree": { "root": { "tag": "body", "children": ["Hi"] } } }' };
    expect((await cli(['validate', 't.json'], files)).code).toBe(0);
    expect((await cli(['validate', 't.json', '--strict'], files)).code).toBe(1);
  });

  it('renders a standalone HTML page, adding CSS files as kits', async () => {
    const files = { 'p.json': example('pricing-table.tree.json'), 'brand.css': '.brand-x { color: red }' };
    const r = await cli(['render', 'p.json', '-o', 'out/p.html', '--kit', 'brand.css'], files);
    expect(r.code).toBe(0);
    expect(r.files['out/p.html']).toMatch(/^<!doctype html>/i);
    expect(r.files['out/p.html']).toContain('.brand-x');
    expect(r.files['out/p.html']).toContain('<table');
  });

  it('picks a tree of a forest by name or number, and says when it picked the first', async () => {
    const files = { 's.json': example('site.forest.json') };
    const first = await cli(['render', 's.json'], files);
    expect(first.err).toContain('Using the first of 2 trees');
    const second = await cli(['render', 's.json', '--tree', '2'], files);
    expect(second.err).toBe('');
    expect(second.out).not.toBe(first.out);
    const missing = await cli(['render', 's.json', '--tree', 'Nope'], files);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('Trees: 1.');
  });

  it('converts between formats and round-trips through JSON', async () => {
    const files: Record<string, string> = { 'l.json': example('landing-page.tree.json') };
    await cli(['convert', 'l.json', '-o', 'l.tree.yaml'], files);
    expect(files['l.tree.yaml']).toMatch(/^format: tree-weaver/m);
    await cli(['convert', 'l.tree.yaml', '--to', 'xml', '-o', 'l.xml'], files);
    await cli(['convert', 'l.xml', '--to', 'json', '-o', 'back.json'], files);
    const before = JSON.parse((await cli(['convert', 'l.tree.yaml', '--to', 'json'], files)).out);
    const after = JSON.parse(files['back.json']);
    expect(after.tree.root).toEqual(before.tree.root);

    const forest = await cli(['convert', '-', '--to', 'yaml'], {}, example('site.forest.json'));
    expect(forest.out).toMatch(/^forest:/m);
    const noTarget = await cli(['convert', 'l.json'], files);
    expect(noTarget.code).toBe(2);
  });

  it('adds a blueprint under a parent given by path, in place', async () => {
    const files: Record<string, string> = { 'm.json': example('minimal.tree.json') };
    await cli(['convert', 'm.json', '-o', 'm.json', '--to', 'json'], files); // give it ids
    const r = await cli(['add', 'm.json', 'card', '--parent', '/0', '--index', '0', '--json'], files);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.path).toBe('/0/0');
    const doc = JSON.parse(files['m.json']);
    expect(doc.tree.root.children[0].children[0].id).toBe(report.id);
    expect(doc.tree.root.children[0].children[0].classes).toContain('card');

    const byId = await cli(['add', 'm.json', 'h2', '--parent', report.id], files);
    expect(byId.code).toBe(0);
    expect(JSON.parse(files['m.json']).tree.root.children[0].children[0].children.at(-1).tag).toBe('h2');
  });

  it('adds a JSON node, rejecting invalid ones with fix hints', async () => {
    const files: Record<string, string> = { 'm.json': example('minimal.tree.json') };
    const r = await cli(['add', 'm.json', '--node', '{ "tag": "p", "classes": ["lead"], "children": ["Hello"] }', '--index=-1'], files);
    expect(r.code).toBe(0);
    const root = JSON.parse(files['m.json']).tree.root;
    expect(root.children.at(-1)).toMatchObject({ tag: 'p', classes: ['lead'] });

    const bad = await cli(['add', 'm.json', '--node', '{ "tag": "iframe" }'], files);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('node.tag');
    expect((await cli(['add', 'm.json', 'card', '--node', '{}'], files)).code).toBe(2);
    expect((await cli(['add', 'm.json', 'nope'], files)).code).toBe(2);
  });

  it('refuses to add inside a leaf or a void branch', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'n.json', '-T', 'article'], files);
    const leafPath = (JSON.stringify(JSON.parse((await cli(['outline', 'n.json', '--json'], files)).out)).match(/"path":"([^"]+)","id":"[^"]+","kind":"leaf"/) ?? [])[1];
    const r = await cli(['add', 'n.json', 'card', '-p', leafPath], files);
    expect(r.code).toBe(1);
    expect(r.err).toContain("can't hold children");
  });

  it('adds to a chosen tree of a forest and keeps the other trees', async () => {
    const files: Record<string, string> = { 's.json': example('site.forest.json') };
    await cli(['add', 's.json', 'divider', '--tree', '2'], files);
    const forest = JSON.parse(files['s.json']).forest;
    expect(forest.trees).toHaveLength(2);
    expect(forest.trees[1].root.children.at(-1).tag).toBe('hr');
    expect(forest.trees[0].root.children.at(-1).tag).not.toBe('hr');
  });

  it('outlines trees with paths and ids', async () => {
    const files = { 's.json': example('site.forest.json') };
    const text = await cli(['outline', 's.json'], files);
    expect(text.out).toMatch(/^forest "/);
    expect(text.out).toMatch(/\/0 {2}<\w+>/);
    const json = JSON.parse((await cli(['outline', 's.json', '--json'], files)).out);
    expect(json.trees).toHaveLength(2);
    expect(json.trees[0].root.path).toBe('/');
  });

  it('lists kit classes from CSS files and documents, and prints the schema', async () => {
    const files = { 'k.css': ':root { --brand: #0a7 } .hero { color: var(--brand) }', 's.json': example('site.forest.json') };
    const kit = JSON.parse((await cli(['kit', 'k.css'], files)).out);
    expect(kit.classes).toContain('hero');
    expect(kit.tokens).toEqual([{ name: '--brand', value: '#0a7' }]);
    expect(JSON.parse((await cli(['kit', 's.json'], files)).out).kits.length).toBeGreaterThan(0);
    const schema = JSON.parse((await cli(['schema'])).out);
    expect(schema.$schema).toContain('2020-12');
  });

  it('reports errors as JSON with --json and bad flags as usage errors', async () => {
    const missing = await cli(['render', 'nope.json', '--json']);
    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.out)).toEqual({ ok: false, error: 'nope.json: no such file' });
    const flag = await cli(['render', 'x.json', '--colour']);
    expect(flag.code).toBe(2);
    expect(flag.err).toContain('--colour');
  });

  it('applies a patch by id and path, using shorthand, and writes the file back', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'p.json', '-T', 'landing'], files);
    const outline = JSON.parse((await cli(['outline', 'p.json', '--json'], files)).out);
    const firstId = outline.root.children[0].id;
    files['edit.json'] = JSON.stringify([
      { op: 'insert', parent: '/', node: { section: ['h2: Pricing', { table: [['Plan', 'Price'], ['Basic', '$5']] }], id: 'pricing', name: 'Pricing' } },
      { op: 'setStyles', target: 'pricing', styles: { padding: '4rem 0', tablet: { padding: '2rem 0' } } },
      { op: 'insert', parent: 'pricing', index: 0, node: 'p.muted: Simple plans' },
      { op: 'update', target: firstId, addClasses: 'sticky' },
    ]);
    const r = await cli(['patch', 'p.json', 'edit.json', '--json'], files);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.changes.map((c: { kind: string }) => c.kind)).toEqual(['insert', 'setStyles', 'insert', 'update']);
    const root = JSON.parse(files['p.json']).tree.root;
    const pricing = root.children.at(-1);
    expect(pricing).toMatchObject({ id: 'pricing', tag: 'section', styles: { lg: { padding: '4rem 0' }, tablet: { padding: '2rem 0' } } });
    expect(pricing.children[0]).toMatchObject({ tag: 'p', classes: ['muted'] });
    expect(root.children[0].classes).toContain('sticky');
    expect((await cli(['validate', 'p.json'], files)).code).toBe(0);
  });

  it('applies all of a patch or none of it', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'p.json', '-T', 'landing'], files);
    const before = files['p.json'];
    const r = await cli(['patch', 'p.json', '--ops', '[{"op":"remove","target":"/0"},{"op":"insert","parent":"/99","node":"x"}]'], files);
    expect(r.code).toBe(1);
    expect(r.err).toContain('ops[1]: Path "/99" does not exist');
    expect(r.err).toContain('Nothing was changed');
    expect(files['p.json']).toBe(before);
    const usage = await cli(['patch', 'p.json', '--ops', '[nope'], files);
    expect(usage.code).toBe(2);
  });

  it('dry-runs a patch and reads YAML patches and forests', async () => {
    const files: Record<string, string> = { 's.yaml': '', 'ops.yaml': '- op: insert\n  parent: /\n  node: "hr:"\n' };
    files['s.yaml'] = (await cli(['convert', 's.json', '--to', 'yaml'], { 's.json': example('site.forest.json') })).out;
    const before = files['s.yaml'];
    const dry = await cli(['patch', 's.yaml', 'ops.yaml', '--tree', '2', '--dry-run'], files);
    expect(dry.code).toBe(0);
    expect(dry.out).toMatch(/^forest:/m);
    expect(files['s.yaml']).toBe(before);
    await cli(['patch', 's.yaml', 'ops.yaml', '--tree', '2'], files);
    const forest = (await cli(['convert', 's.yaml', '--to', 'json'], files)).out;
    expect(JSON.parse(forest).forest.trees[1].root.children.at(-1).tag).toBe('hr');
  });

  it('adds shorthand nodes', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'a.json'], files);
    expect((await cli(['add', 'a.json', '--node', '{"grid": 2, "children": ["@card", "@card"]}'], files)).code).toBe(0);
    expect((await cli(['add', 'a.json', '--node', '"h2: Title"', '--index', '0'], files)).code).toBe(0);
    const root = JSON.parse(files['a.json']).tree.root;
    expect(root.children[0].tag).toBe('h2');
    expect(root.children.at(-1)).toMatchObject({ type: 'grid' });
  });

  it('expands shorthand into a document that round-trips through every data format', async () => {
    const files: Record<string, string> = {
      'page.short.yaml': [
        'tree:',
        '  name: Landing',
        '  root:',
        '    - nav.nav: ["strong: Brand", { row: ["a[href=#pricing]: Pricing"] }]',
        '    - use: hero',
        '    - section: ["h2: Features", { grid: 3, children: ["@card", "@card", "@card"] }]',
        '      name: Features',
        '    - footer: "p.muted: Made with Tree Weaver"',
        '',
      ].join('\n'),
    };
    const r = await cli(['expand', 'page.short.yaml', '-o', 'page.tree.json', '--json'], files);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ valid: true, format: 'json' });
    const doc = JSON.parse(files['page.tree.json']);
    expect(doc.tree.name).toBe('Landing');
    const canonical = JSON.stringify(doc.tree.root);
    for (const to of ['yaml', 'xml']) {
      await cli(['convert', 'page.tree.json', '--to', to, '-o', `page.${to}`], files);
      await cli(['convert', `page.${to}`, '--to', 'json', '-o', `back.${to}.json`], files);
      expect(JSON.stringify(JSON.parse(files[`back.${to}.json`]).tree.root)).toBe(canonical);
    }
    expect((await cli(['render', 'page.tree.json'], files)).out).toContain('<h2');
  });

  it('explains shorthand mistakes', async () => {
    const r = await cli(['expand', '-'], {}, '[{ "h2": "a", "p": "b" }]');
    expect(r.code).toBe(1);
    expect(r.err).toContain('root.children[0]');
    expect(JSON.parse((await cli(['schema', '--patch'])).out).title).toBe('Tree Weaver patch');
  });

  it('ships example patches and shorthand that work and match the patch schema', async () => {
    const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
    const patchValid = ajv.compile(TREE_WEAVER_PATCH_SCHEMA);
    const patch = JSON.parse(example('landing-page.patch.json'));
    expect(patchValid(patch), JSON.stringify(patchValid.errors)).toBe(true);
    expect(patchValid([{ op: 'insert', node: 'x', colour: 'red' }])).toBe(false);
    const files: Record<string, string> = { 'l.json': example('landing-page.tree.json'), 'p.json': example('landing-page.patch.json'), 's.yaml': example('landing-page.short.yaml') };
    expect((await cli(['patch', 'l.json', 'p.json'], files)).code).toBe(0);
    expect((await cli(['validate', 'l.json', '--strict'], files)).code).toBe(0);
    expect((await cli(['expand', 's.yaml', '-o', 's.json'], files)).code).toBe(0);
    expect((await cli(['validate', 's.json', '--strict'], files)).code).toBe(0);
  });
});


describe('tree-weaver link', () => {
  it('packs a file into an editor link that decodes back to the document', async () => {
    const files = { 'm.json': example('minimal.tree.json') };
    const r = await cli(['link', 'm.json', '--json'], files);
    expect(r.code).toBe(0);
    const { url } = JSON.parse(r.out);
    expect(url).toMatch(/^https:\/\/hynding\.github\.io\/tree-weaver\/#doc=[A-Za-z0-9_-]+$/);
    const doc = JSON.parse(Buffer.from(url.split('#doc=')[1], 'base64url').toString('utf8'));
    expect(doc.format).toBe('tree-weaver');
    expect(doc.tree.root.tag).toBe('body');
  });

  it('passes URLs as ?src= and takes another editor', async () => {
    const r = await cli(['link', 'https://example.com/a b.tree.json', '--editor', 'http://localhost:3333/']);
    expect(r.out.trim()).toBe('http://localhost:3333/?src=https%3A%2F%2Fexample.com%2Fa+b.tree.json');
    expect((await cli(['link', 'x.json', '--editor', 'nope'])).code).toBe(2);
  });
});

describe('tree-weaver export', () => {
  const files = () => ({ 'page.json': example('landing-page.tree.json') });

  it('writes a React component, its CSS and kits to a folder', async () => {
    const r = await cli(['export', 'page.json', '-o', 'src/components/', '--json'], files());
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.entry).toMatch(/^src\/components\/\w+\.jsx$/);
    expect(r.files[report.entry]).toContain('export default function');
    expect(report.files.some((p: string) => p.endsWith('.css'))).toBe(true);
  });

  it('prints Vue with Tailwind, and several files with headers', async () => {
    const vue = await cli(['export', 'page.json', '-f', 'vue', '-s', 'tailwind'], files());
    expect(vue.code).toBe(0);
    expect(vue.out).toContain('<template>');
    expect(vue.out).toContain('<style src="./kits.css">');
    const html = await cli(['export', 'page.json', '--framework', 'html'], files());
    expect(html.out).toContain('===== index.html =====');
    expect(html.out).toContain('===== base.css =====');
  });

  it('names the component, writes TypeScript and rejects unknown frameworks', async () => {
    const r = await cli(['export', 'page.json', '--ts', '-n', 'Home', '-o', 'out', '--json'], files());
    expect(JSON.parse(r.out).entry).toBe('out/Home.tsx');
    const bad = await cli(['export', 'page.json', '-f', 'angular'], files());
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('react, vue, svelte, html, swiftui, flutter');
  });

  it('writes SwiftUI and Flutter files', async () => {
    const swift = await cli(['export', 'page.json', '-f', 'swiftui'], files());
    expect(swift.code).toBe(0);
    expect(swift.out).toContain('import SwiftUI');
    const dart = await cli(['export', 'page.json', '-f', 'flutter', '-n', 'Home', '-o', 'lib', '--json'], files());
    const report = JSON.parse(dart.out);
    expect(report.entry).toBe('lib/home.dart');
    expect(report.styling).toBeUndefined();
    expect(dart.files['lib/home.dart']).toContain('class Home extends StatelessWidget');
  });
});

describe('tree-weaver lint', () => {
  const bad = JSON.stringify({ tree: { name: 'Bad', root: { tag: 'body', children: [{ kind: 'leaf', type: 'image', value: 'a.png' }, { tag: 'h1', children: ['A'] }, { tag: 'h3', children: ['B'] }] } } });

  it('reports issues with paths and fixes, and exits 1 on errors', async () => {
    const r = await cli(['lint', 'bad.json'], { 'bad.json': bad });
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAILED "Bad": 1 error, 1 warning');
    expect(r.out).toContain('error image-alt at /0');
    expect(r.out).toContain('Fix:');
    const json = JSON.parse((await cli(['lint', 'bad.json', '--json'], { 'bad.json': bad })).out);
    expect(json.ok).toBe(false);
    expect(json.trees[0].issues.map((i: { rule: string }) => i.rule)).toEqual(['image-alt', 'heading-order']);
  });

  it('passes clean examples, fails warnings with --strict, and checks every tree of a forest', async () => {
    expect((await cli(['lint', 'p.json'], { 'p.json': example('pricing-table.tree.json') })).code).toBe(0);
    const warn = JSON.stringify({ tree: { name: 'W', root: { tag: 'body', children: [{ tag: 'h1', children: ['A'] }, { tag: 'a', children: ['x'] }] } } });
    expect((await cli(['lint', 'w.json'], { 'w.json': warn })).code).toBe(0);
    expect((await cli(['lint', 'w.json', '--strict'], { 'w.json': warn })).code).toBe(1);
    const forest = JSON.parse((await cli(['lint', 's.json', '--json'], { 's.json': example('site.forest.json') })).out);
    expect(forest.trees).toHaveLength(2);
  });

  it('renders with an injected browser and checks display names', async () => {
    let pages = 0;
    const browser = {
      async newPage() {
        pages++;
        return {
          setContent: async () => undefined,
          evaluate: async <T>() => ({ pageWidth: 500, pageHeight: 900, overflow: [], contrast: [], broken: [] }) as T,
          close: async () => undefined,
        };
      },
      close: async () => undefined,
    };
    const m = memoryIO({ 'p.json': example('pricing-table.tree.json') });
    m.io.launchBrowser = async () => browser;
    const code = await run(['lint', 'p.json', '--render', '-d', 'tablet,mobile-portrait'], m.io);
    expect(code).toBe(0);
    expect(pages).toBe(2);
    expect(m.out()).toContain('mobile-portrait: 390×844, page 500×900 (scrolls sideways)');
    expect((await cli(['lint', 'p.json', '-d', 'tv', '--render'], { 'p.json': '{}' })).code).toBe(2);
    expect((await cli(['lint', 'p.json', '-d', 'tablet'], { 'p.json': '{}' })).code).toBe(2);
  });

  it('saves a version before patching, then diffs and restores it', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'p.json', '-T', 'landing', '-n', 'Home'], files);
    const original = files['p.json'];
    expect((await cli(['versions', 'p.json'], files)).out).toContain('No versions of p.json yet');
    expect((await cli(['versions', 'p.json', 'save', '-n', 'First draft'], files)).out).toContain('Saved "First draft"');
    await cli(['patch', 'p.json', '--ops', '[{"op":"insert","parent":"/","node":{"section":["h2: Pricing"],"name":"Pricing"}}]'], files);
    expect(files['.tree-weaver/p.json.versions.json']).toBeDefined();
    const list = JSON.parse((await cli(['versions', 'p.json', '--json'], files)).out);
    expect(list.versions.map((v: { name: string; auto?: boolean }) => [v.name, !!v.auto])).toEqual([
      ['First draft', false],
      ['Before patch', true],
    ]);
    const diff = await cli(['versions', 'p.json', 'diff', 'latest'], files);
    expect(diff.out).toContain('+ Added Pricing');
    const restored = await cli(['versions', 'p.json', 'restore', 'first draft'], files);
    expect(restored.code).toBe(0);
    expect(files['p.json']).toBe(original);
    // The patched file was kept before the restore, so the restore can be undone.
    const after = JSON.parse((await cli(['versions', 'p.json', '--json'], files)).out).versions;
    expect(after.at(-1).name).toBe('Before restoring "First draft"');
    expect((await cli(['versions', 'p.json', 'restore', 'nope'], files)).code).toBe(1);
    expect((await cli(['versions', 'p.json', 'fly'], files)).code).toBe(2);
    await cli(['patch', 'p.json', '--no-version', '--ops', '[{"op":"remove","target":"/0"}]'], files);
    expect(JSON.parse((await cli(['versions', 'p.json', '--json'], files)).out).versions).toHaveLength(3);
    // A damaged log is never written over.
    files['.tree-weaver/p.json.versions.json'] = '{"versions": [';
    const damaged = await cli(['patch', 'p.json', '--ops', '[{"op":"remove","target":"/0"}]'], files);
    expect(damaged.code).toBe(1);
    expect(damaged.err).toContain('damaged');
    expect(files['.tree-weaver/p.json.versions.json']).toBe('{"versions": [');
  });

  it('diffs two documents', async () => {
    const files: Record<string, string> = {};
    await cli(['new', 'a.json', '-T', 'landing'], files);
    files['b.json'] = files['a.json'];
    await cli(['patch', 'b.json', '--no-version', '--ops', '[{"op":"setStyles","target":"/0","styles":{"tablet":{"padding":"1rem"}}},{"op":"remove","target":"/1"}]'], files);
    const r = await cli(['diff', 'a.json', 'b.json'], files);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^~ Changed styles on .+$/m);
    expect(r.out).toMatch(/^- Removed .+$/m);
    const same = await cli(['diff', 'a.json', 'a.json', '--json'], files);
    expect(JSON.parse(same.out).empty).toBe(true);
  });
});

describe('tree-weaver tokens', () => {
  const doc = () => ({
    'page.json': JSON.stringify({
      format: 'tree-weaver',
      version: 1,
      tree: { name: 'Page', root: { tag: 'body', children: [{ tag: 'div', styles: { lg: { background: 'var(--brand)', padding: 'var(--gap)' } }, children: [{ type: 'text', value: 'Hi' }] }] } },
      kits: [{ name: 'Kit', css: ':root { --brand: #2f6f4f; --gap: 1rem; }' }],
    }),
  });

  it('lists tokens with their kinds', async () => {
    const r = await cli(['tokens', 'page.json', '--json'], doc());
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).tokens.map((t: { name: string; kind: string }) => `${t.name}:${t.kind}`)).toEqual(['--brand:color', '--gap:space']);
    expect((await cli(['tokens', 'page.json'], doc())).out).toMatch(/--brand\s+color\s+#2f6f4f/);
  });

  it('edits tokens into a token kit and writes the document back', async () => {
    const r = await cli(['tokens', 'page.json', '--set', 'brand=#ff0000', '--set', 'hero=4rem', '--kind', 'hero=space', '--no-version'], doc());
    expect(r.code).toBe(0);
    const saved = JSON.parse(r.files['page.json']);
    expect(saved.kits[1]).toMatchObject({ name: 'Tokens', source: 'tokens', tokens: [{ name: '--brand', value: '#ff0000' }, { name: '--hero', value: '4rem', kind: 'space' }] });
    expect(r.out).toMatch(/--brand\s+color\s+#ff0000\s+\[edited, kit: #2f6f4f\]/);
    const reset = await cli(['tokens', 'page.json', '--reset', 'brand', '--json', '--no-version'], r.files);
    expect(JSON.parse(reset.out).tokens[0]).toMatchObject({ name: '--brand', value: '#2f6f4f', edited: false });
  });

  it('writes edited tokens in the -o file\'s format', async () => {
    const r = await cli(['tokens', 'page.json', '--set', 'brand=#ff0000', '-o', 'page.xml'], doc());
    expect(r.code).toBe(0);
    expect(r.files['page.xml']).toMatch(/^<\?xml/);
    expect(r.files['page.json']).not.toContain('#ff0000');
  });

  it('writes tokens for each platform', async () => {
    expect((await cli(['tokens', 'page.json', '-f', 'swift'], doc())).out).toContain('static let brand = Color(');
    expect((await cli(['tokens', 'page.json', '-f', 'dart'], doc())).out).toContain('static const double gap = 16;');
    expect((await cli(['tokens', 'page.json', '-f', 'tailwind'], doc())).out).toContain('--color-brand: var(--brand);');
    expect((await cli(['tokens', 'page.json', '-f', 'tailwind-v3'], doc())).out).toContain('spacing: {');
    expect(JSON.parse((await cli(['tokens', 'page.json', '-f', 'json'], doc())).out).brand.$value).toBe('#2f6f4f');
    expect((await cli(['tokens', 'page.json', '-f', 'css'], doc())).out).toContain(':root {\n  --brand: #2f6f4f;');
    expect((await cli(['tokens', 'page.json', '-f', 'nope'], doc())).code).toBe(2);
    expect((await cli(['tokens', 'page.json', '--set', 'bad'], doc())).code).toBe(2);
  });

  it('exports native files with DesignTokens', async () => {
    const r = await cli(['export', 'page.json', '-f', 'swiftui', '-o', 'ios', '--json'], doc());
    expect(r.files['ios/DesignTokens.swift']).toContain('enum DesignTokens');
    expect(r.files['ios/Page.swift']).toContain('.background(DesignTokens.brand)');
  });
});

describe('tree-weaver components', () => {
  const forest = () => ({
    'site.json': JSON.stringify({
      format: 'tree-weaver',
      version: 1,
      forest: {
        name: 'Site',
        trees: [
          {
            name: 'Home',
            root: {
              tag: 'body',
              children: [
                { id: 'b_card', tag: 'article', name: 'Card', styles: { lg: { display: 'flex' } }, children: [{ tag: 'h3', children: [{ type: 'text', value: '{{title}}' }] }, { tag: 'span', attrs: { 'data-show-if': 'badge' }, children: ['New'] }] },
              ],
            },
          },
        ],
      },
    }),
  });

  it('saves a branch as a component, inserts instances with props and variants, lists and exports it', async () => {
    const saved = await cli(['components', 'site.json', 'save', 'b_card', '-n', 'Card', '--no-version', '--json'], forest());
    expect(saved.code).toBe(0);
    const id = JSON.parse(saved.out).component.id;
    let doc = JSON.parse(saved.files['site.json']);
    expect(doc.forest.components[0]).toMatchObject({ id, name: 'Card', props: [{ name: 'title' }, { name: 'badge', type: 'boolean' }] });
    expect(doc.forest.trees[0].root.children[0]).toMatchObject({ id: 'b_card', instance: { component: id } });

    // Add a variant by hand, then insert an instance that uses it on phones.
    doc.forest.components[0].variants = [{ name: 'stacked', styles: { [doc.forest.components[0].root.id]: { lg: { 'flex-direction': 'column' } } } }];
    const files = { 'site.json': JSON.stringify(doc) };
    const ins = await cli(['components', 'site.json', 'insert', 'Card', '--prop', 'title=Hello', '--prop', 'badge=true', '--variant', 'mobile-portrait=stacked', '--no-version'], files);
    expect(ins.code).toBe(0);
    doc = JSON.parse(ins.files['site.json']);
    const inst = doc.forest.trees[0].root.children[1];
    expect(inst.instance).toEqual({ component: id, props: { title: 'Hello', badge: 'true' }, variants: { 'mobile-portrait': 'stacked' } });
    expect(inst.styles['mobile-portrait']).toEqual({ 'flex-direction': 'column' });
    expect(JSON.stringify(inst.children)).toContain('Hello');
    expect((await cli(['components', 'site.json', 'insert', 'Card', '--variant', 'nope'], files)).code).toBe(2);
    // `-` is the base look on a display, as in the MCP tool and the docs.
    expect((await cli(['components', 'site.json', 'insert', 'Card', '--variant', 'lg=stacked', '--variant', 'mobile-portrait=-', '--no-version'], { ...files })).code).toBe(0);

    const list = await cli(['components', 'site.json', '--json'], ins.files);
    expect(JSON.parse(list.out).components[0]).toMatchObject({ name: 'Card', variants: ['stacked'], instances: 2 });

    const out = await cli(['export', 'site.json', '--component', 'Card', '-f', 'react'], ins.files);
    expect(out.code).toBe(0);
    expect(out.out).toContain('export default function Card({ title = "", badge = false, variant = "" })');
    expect(out.out).toContain('{badge && (<span>New</span>)}');
    expect((await cli(['export', 'site.json', '--component', 'Nope'], ins.files)).err).toContain('Components: Card');
  });
});

describe('stdout output and argument checks', () => {
  it('writes only the document to stdout with -o -', async () => {
    const made = await cli(['new', 'home.tree.json', '--template', 'landing']);
    const r = await cli(['render', 'home.tree.json', '-o', '-'], made.files);
    expect(r.code).toBe(0);
    expect(r.out.trimEnd().endsWith('</html>')).toBe(true);
    expect(r.out).not.toContain('Wrote -');
    const c = await cli(['convert', 'home.tree.json', '--to', 'yaml', '-o', '-', '--json'], made.files);
    expect(c.out).not.toContain('"output"');
  });

  it('keeps edit commands to one document on stdout, without version logs for "-"', async () => {
    const made = await cli(['new', 'home.tree.json', '--template', 'landing']);
    const add = await cli(['add', 'home.tree.json', 'section', '-o', '-', '--json'], made.files);
    expect(add.code).toBe(0);
    expect(JSON.parse(add.out).format).toBe('tree-weaver');
    const piped = await cli(['add', '-', 'section', '-o', '-'], {}, made.files['home.tree.json']);
    expect(JSON.parse(piped.out).format).toBe('tree-weaver');
    expect(Object.keys(piped.files).some((f) => f.includes('versions'))).toBe(false);
    const tok = await cli(['tokens', 'home.tree.json', '--set', 'brand=#f00', '-o', '-'], made.files);
    expect(JSON.parse(tok.out).format).toBe('tree-weaver');
  });

  it('keeps a version when the output names the input another way', async () => {
    const made = await cli(['new', 'home.tree.json', '--template', 'landing']);
    const r = await cli(['add', 'home.tree.json', 'section', '-o', './home.tree.json'], made.files);
    expect(r.code).toBe(0);
    expect(Object.keys(r.files).some((f) => f.includes('versions'))).toBe(true);
  });

  it('checks components insert --index like add does', async () => {
    const made = await cli(['new', 'site.forest.json', '--forest', '--template', 'landing']);
    const forest = JSON.parse(made.files['site.forest.json']).forest;
    const branchId = forest.trees[0].root.children[0].id;
    const saved = await cli(['components', 'site.forest.json', 'save', branchId, '--name', 'Hero'], made.files);
    expect(saved.code).toBe(0);
    const bad = await cli(['components', 'site.forest.json', 'insert', 'Hero', '--index', 'abc'], saved.files);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('--index must be a whole number');
    const end = await cli(['components', 'site.forest.json', 'insert', 'Hero', '--index=-1', '--json'], saved.files);
    expect(end.code).toBe(0);
    const root = JSON.parse(end.files['site.forest.json']).forest.trees[0].root;
    expect(root.children.at(-1).id).toBe(JSON.parse(end.out).id);
  });
});

describe('versions counted from the newest', () => {
  it('accepts -1 as a version', async () => {
    const made = await cli(['new', 'home.tree.json', '--template', 'landing']);
    const added = await cli(['add', 'home.tree.json', 'section'], made.files);
    const r = await cli(['versions', 'home.tree.json', 'diff', '-1'], added.files);
    expect(r.err).not.toContain('Unknown option');
    expect(r.code).toBe(0);
  });

  it('keeps -1 as a name when it is the value of --name', async () => {
    const made = await cli(['new', 'home.tree.json', '--template', 'landing']);
    // `-n -1` is ambiguous to the argument parser (a usage error, never a garbled name); `--name=-1` works.
    expect((await cli(['versions', 'home.tree.json', 'save', '-n', '-1'], made.files)).code).toBe(2);
    const r = await cli(['versions', 'home.tree.json', 'save', '--name=-1', '--json'], made.files);
    expect(r.code).toBe(0);
    const log = Object.entries(r.files).find(([f]) => f.includes('versions'))![1];
    expect(JSON.parse(log).versions[0].name).toBe('-1');
  });

  it('writes an edit in the format of the -o file it names', async () => {
    const made = await cli(['new', 'page.tree.json', '--bare']);
    const r = await cli(['patch', 'page.tree.json', '--ops', '[{"op":"insert","node":"h1: Hi"}]', '-o', 'page.html'], made.files);
    expect(r.code).toBe(0);
    expect(r.files['page.html']).toMatch(/^<!doctype html>/i);
    expect(r.files['page.html']).toContain('>Hi</h1>');
  });
});

describe('tree-weaver parts', () => {
  it('lists page layouts and parts, or one slot', async () => {
    const all = await cli(['parts', '--json']);
    expect(all.code).toBe(0);
    const report = JSON.parse(all.out);
    expect(report.layouts.map((l: { id: string }) => l.id)).toContain('blog-sidebar');
    expect(report.parts.length).toBeGreaterThan(30);
    const headers = await cli(['parts', '--slot', 'header']);
    expect(headers.out).toContain('header-masthead');
    expect(headers.out).not.toContain('footer-simple');
    expect((await cli(['parts', '--slot', 'nope'])).code).toBe(2);
  });

  it('starts a page from a layout, swaps a part and moves the page to another layout', async () => {
    const made = await cli(['new', 'blog.json', '--template', 'blog-sidebar']);
    expect(made.code).toBe(0);
    const shown = await cli(['parts', 'blog.json', '--json'], made.files);
    const page = JSON.parse(shown.out);
    expect(page.layout).toBe('blog-sidebar');
    expect(page.areas.map((a: { part: string }) => a.part)).toEqual(['header-classic', 'content-post-list', 'sidebar-widgets', 'footer-columns']);

    const swapped = await cli(['parts', 'blog.json', 'swap', page.areas[0].path, 'header-centered', '--no-version'], made.files);
    expect(swapped.code).toBe(0);
    expect(swapped.out).toContain('header-centered');
    const after = JSON.parse((await cli(['parts', 'blog.json', '--json'], swapped.files)).out);
    expect(after.areas[0]).toMatchObject({ area: 'header', part: 'header-centered' });

    const moved = await cli(['parts', 'blog.json', 'layout', 'magazine', '--no-version', '--json'], swapped.files);
    expect(moved.code).toBe(0);
    const result = JSON.parse(moved.out);
    expect(result.layout).toBe('magazine');
    expect(result.added).toEqual(['hero-featured-posts', 'section-newsletter']);
    expect(result.areas[0].part).toBe('header-centered');
    expect((await cli(['validate', 'blog.json'], moved.files)).code).toBe(0);
    expect((await cli(['parts', 'blog.json', 'swap', '/0/0', 'nope'], moved.files)).code).toBe(2);
  });

  it('swaps the part around a node, and refuses branches that are not parts or sit inside an instance', async () => {
    const made = await cli(['new', 'site.json', '--template', 'saas', '--forest']);
    const page = JSON.parse((await cli(['parts', 'site.json', '--json'], made.files)).out);
    // The grid itself is not a part.
    const grid = await cli(['parts', 'site.json', 'swap', '/0', 'footer-simple', '--no-version'], made.files);
    expect(grid.code).not.toBe(0);
    expect(grid.err).toContain('not a part');
    // A heading inside the hero swaps the hero.
    const inside = await cli(['parts', 'site.json', 'swap', `${page.areas[1].path}/0`, 'hero-split', '--no-version', '--json'], made.files);
    expect(inside.code).toBe(0);
    expect(JSON.parse(inside.out).path).toBe(page.areas[1].path);
    // Inside an instance's header, the swap takes the whole instance (the header is its root).
    const savedHeader = await cli(['components', 'site.json', 'save', page.areas[0].id, '-n', 'Header', '--no-version'], inside.files);
    const hdoc = JSON.parse(savedHeader.files['site.json']);
    const header = hdoc.forest.trees[0].root.children[0].children[0];
    expect(header.instance).toBeTruthy();
    const whole = await cli(['parts', 'site.json', 'swap', header.children[0].id, 'header-classic', '--no-version', '--json'], savedHeader.files);
    expect(whole.code).toBe(0);
    expect(JSON.parse(whole.out).path).toBe('/0/0');
    // Save the whole page grid as a component: its parts follow the component and can't be swapped.
    const saved = await cli(['components', 'site.json', 'save', '/0', '-n', 'Page', '--no-version'], inside.files);
    expect(saved.code).toBe(0);
    const doc = JSON.parse(saved.files['site.json']);
    const gridInst = doc.forest.trees[0].root.children[0];
    expect(gridInst.instance).toBeTruthy();
    const refused = await cli(['parts', 'site.json', 'swap', gridInst.children[1].id, 'hero-centered', '--no-version'], saved.files);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain('component instance');
    expect(refused.files['site.json']).toBe(saved.files['site.json']);
    expect((await cli(['parts', 'site.json', 'layout', 'portfolio', '--no-version'], saved.files)).code).not.toBe(0);
  });

  it('says when a tree has no page layout', async () => {
    const made = await cli(['new', 'home.json', '--template', 'landing']);
    expect((await cli(['parts', 'home.json'], made.files)).out).toContain('no page layout');
    expect((await cli(['parts', 'home.json', 'layout', 'saas'], made.files)).code).not.toBe(0);
  });
});
