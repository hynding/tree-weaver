import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { createServer } from './server';

const example = (name: string) => readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');

let root: string;

async function connect(readOnly = false) {
  const server = createServer({ root, readOnly });
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = (await client.callTool({ name, arguments: args })) as {
      content: { type: string; text?: string; data?: string }[];
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
    const text = res.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    return { ...res, text };
  };
  return { client, call };
}

const file = (name: string) => JSON.parse(readFileSync(join(root, name), 'utf8'));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tw-mcp-'));
});

describe('Tree Weaver MCP server', () => {
  it('lists its tools, resources and prompt, with instructions', async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(['create_tree', 'outline', 'patch_tree', 'validate', 'render_html', 'export_component', 'convert', 'check_layout', 'screenshot', 'catalog', 'kit_manifest', 'list_tokens', 'set_tokens', 'list_components', 'save_component', 'insert_component', 'page_parts']));
    expect(client.getInstructions()).toContain('patch_tree');
    const resources = (await client.listResources()).resources.map((r) => r.uri);
    expect(resources).toContain('tree-weaver://schema/document');
    expect(resources).toContain('tree-weaver://guide/components');
    const schema = await client.readResource({ uri: 'tree-weaver://schema/patch' });
    expect(JSON.parse((schema.contents[0] as { text: string }).text).$schema).toContain('2020-12');
    const guide = await client.readResource({ uri: 'tree-weaver://guide/shorthand' });
    expect((guide.contents[0] as { text: string }).text).toContain('# Authoring shorthand');
    const prompt = await client.getPrompt({ name: 'build_layout', arguments: { brief: 'A bakery home page' } });
    expect(JSON.stringify(prompt.messages)).toContain('A bakery home page');
  });

  it('creates a tree from a template and refuses to overwrite it', async () => {
    const { call } = await connect();
    const r = await call('create_tree', { path: 'home.tree.json', template: 'landing', name: 'Home' });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('Created tree "Home" in home.tree.json');
    expect(r.text).toMatch(/\/0 {2}<header>/);
    expect(file('home.tree.json').kits[0].name).toBe('Weaver Basic');
    const again = await call('create_tree', { path: 'home.tree.json' });
    expect(again.isError).toBe(true);
    expect(again.text).toContain('already exists');
  });

  it('creates a starter forest from the template gallery and lists the starters', async () => {
    const { call } = await connect();
    const r = await call('create_tree', { path: 'admin.forest.json', starter: 'dashboard', name: 'Admin' });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('Created forest "Admin" in admin.forest.json');
    const doc = file('admin.forest.json');
    expect(doc.forest.trees.map((t: { name: string }) => t.name)).toEqual(['Overview', 'Settings']);
    expect(doc.forest.components.map((c: { name: string }) => c.name)).toEqual(['Button', 'Stat tile', 'Form field']);
    expect(doc.forest.kits.map((k: { name: string }) => k.name)).toEqual(['Lumen theme']);
    const both = await call('create_tree', { template: 'landing', starter: 'landing' });
    expect(both.isError).toBe(true);
    const list = await call('catalog', { kind: 'starters' });
    expect(list.text).toContain('- form:');
  });

  it('creates a tree from shorthand, as a list or as text', async () => {
    const { call } = await connect();
    const r = await call('create_tree', { path: 'p.tree.json', name: 'Promo', shorthand: ['h1: Hello', { grid: 3, children: ['@card', '@card', '@card'] }] });
    expect(r.isError).toBeFalsy();
    const doc = file('p.tree.json');
    expect(doc.tree.name).toBe('Promo');
    expect(doc.tree.root.children[0].tag).toBe('h1');
    expect(doc.tree.root.children[1].children).toHaveLength(3);
    const yaml = await call('create_tree', { shorthand: '- "h2: From YAML"\n- p: Some text\n' });
    expect(yaml.text).toContain('"tag": "h2"');
    const bad = await call('create_tree', { shorthand: [{ tag: 'iframe' }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('errors');
  });

  it('outlines and patches a file in place, all or nothing', async () => {
    const { call } = await connect();
    writeFileSync(join(root, 'site.forest.json'), example('site.forest.json'));
    const outline = await call('outline', { path: 'site.forest.json' });
    expect(outline.text).toMatch(/^forest "/);
    expect((outline.structuredContent!.trees as unknown[]).length).toBe(2);

    const r = await call('patch_tree', {
      path: 'site.forest.json',
      tree: '2',
      ops: [
        { op: 'insert', parent: '/', node: 'h2: Added by an agent' },
        { op: 'setStyles', target: '/', styles: { padding: '2rem', tablet: { padding: '1rem' } } },
      ],
    });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('Applied 2 operations');
    const forest = file('site.forest.json').forest;
    expect(forest.trees).toHaveLength(2);
    expect(forest.trees[1].root.children.at(-1).tag).toBe('h2');
    expect(forest.trees[1].root.styles.tablet.padding).toBe('1rem');

    const before = readFileSync(join(root, 'site.forest.json'), 'utf8');
    const bad = await call('patch_tree', { path: 'site.forest.json', ops: [{ op: 'insert', node: 'p: ok' }, { op: 'remove', target: '/99' }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('Nothing was changed');
    expect(readFileSync(join(root, 'site.forest.json'), 'utf8')).toBe(before);
  });

  it('patches an inline document and supports dry runs', async () => {
    const { call } = await connect();
    const doc = example('minimal.tree.json');
    const r = await call('patch_tree', { document: doc, ops: '[{"op":"insert","node":"@divider"}]' });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('"tag": "hr"');
    writeFileSync(join(root, 'm.json'), doc);
    const dry = await call('patch_tree', { path: 'm.json', ops: [{ op: 'insert', node: 'p: hi' }], dryRun: true });
    expect(dry.text).toContain('Nothing was written');
    expect(readFileSync(join(root, 'm.json'), 'utf8')).toBe(doc);
  });

  it('validates with paths and hints', async () => {
    const { call } = await connect();
    const ok = await call('validate', { document: example('landing-page.tree.json') });
    expect(ok.structuredContent!.valid).toBe(true);
    const bad = await call('validate', { document: '{"tree":{"root":{"tag":"body","children":[{"tag":"script"}]}}}' });
    expect(bad.structuredContent!.valid).toBe(false);
    expect(bad.text).toContain('tree.root.children[0].tag');
    expect(bad.text).toContain('Fix:');
  });

  it('renders HTML and converts formats', async () => {
    const { call } = await connect();
    writeFileSync(join(root, 'p.json'), example('pricing-table.tree.json'));
    const html = await call('render_html', { path: 'p.json', output: 'out/p.html' });
    expect(html.text).toContain('Wrote out/p.html');
    expect(readFileSync(join(root, 'out/p.html'), 'utf8')).toMatch(/^<!doctype html>/i);
    const yaml = await call('convert', { path: 'p.json', to: 'yaml' });
    expect(yaml.text).toMatch(/format: tree-weaver/);
    const md = await call('convert', { path: 'p.json', to: 'markdown' });
    expect(md.text).toContain('keeps the content but not every style');
  });

  it('exports components inline or into a folder', async () => {
    const { call } = await connect();
    writeFileSync(join(root, 'p.json'), example('landing-page.tree.json'));
    const vue = await call('export_component', { path: 'p.json', framework: 'vue', styling: 'tailwind' });
    expect(vue.isError).toBeFalsy();
    expect(vue.text).toContain('<template>');
    expect(vue.structuredContent!.entry).toMatch(/\.vue$/);
    const react = await call('export_component', { path: 'p.json', framework: 'react', typescript: true, name: 'Home', outputDir: 'src/ui' });
    expect(react.text).toContain('Wrote src/ui/Home.tsx');
    expect(readFileSync(join(root, 'src/ui/Home.tsx'), 'utf8')).toContain('export default function Home()');
    expect(existsSync(join(root, 'src/ui/Home.css'))).toBe(true);
    const escape = await call('export_component', { path: 'p.json', framework: 'html', outputDir: '../outside' });
    expect(escape.isError).toBe(true);
    const swift = await call('export_component', { path: 'p.json', framework: 'swiftui' });
    expect(swift.text).toContain('struct LandingPage: View');
    expect(swift.structuredContent!.entry).toBe('LandingPage.swift');
    const flutter = await call('export_component', { path: 'p.json', framework: 'flutter', outputDir: 'lib' });
    expect(flutter.isError).toBeFalsy();
    expect(readFileSync(join(root, 'lib/landing_page.dart'), 'utf8')).toContain('class LandingPage extends StatelessWidget');
  });

  it('checks layouts with fixes, without a browser', async () => {
    const { call } = await connect();
    const doc = JSON.stringify({ tree: { name: 'Bad', root: { tag: 'body', children: [{ kind: 'leaf', type: 'image', value: 'a.png' }, { tag: 'div', styles: { lg: { width: '900px' } }, children: ['x'] }] } } });
    const r = await call('check_layout', { document: doc, render: false });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.ok).toBe(false);
    expect(r.structuredContent!.rendered).toBe(false);
    expect(r.text).toContain('error image-alt at /0');
    expect(r.text).toMatch(/fixed-width at \/1 \[tablet, mobile-landscape, mobile-portrait\]/);
    expect(r.text).toContain('Fix:');
  });

  it('lists the catalog and kit classes', async () => {
    const { call } = await connect();
    expect((await call('catalog', { kind: 'blueprints' })).text).toContain('- card');
    expect((await call('catalog', { kind: 'displays' })).text).toContain('mobile-portrait');
    writeFileSync(join(root, 'brand.css'), ':root { --brand: #0a7 } .hero-x { color: var(--brand) }');
    const kit = await call('kit_manifest', { paths: ['brand.css'] });
    expect(kit.structuredContent!.classes).toContain('hero-x');
  });

  it('lists and edits design tokens', async () => {
    const { call } = await connect();
    await call('create_tree', { path: 'tokens.tree.json', template: 'landing' });
    const list = await call('list_tokens', { path: 'tokens.tree.json' });
    expect(list.text).toMatch(/--tw-color-accent: #2f6f4f\s+\[color\]/);
    const set = await call('set_tokens', { path: 'tokens.tree.json', tokens: [{ name: 'tw-color-accent', value: '#ff0000' }, { name: '--hero-gap', value: '4rem', kind: 'space' }] });
    expect(set.isError).toBeFalsy();
    expect(set.text).toContain('--tw-color-accent: #ff0000  [color, edited]');
    const doc = JSON.parse(readFileSync(join(root, 'tokens.tree.json'), 'utf8'));
    expect(doc.kits.at(-1)).toMatchObject({ source: 'tokens', tokens: [{ name: '--tw-color-accent', value: '#ff0000' }, { name: '--hero-gap', value: '4rem', kind: 'space' }] });
    expect((await call('set_tokens', { path: 'tokens.tree.json', tokens: [{ name: 'bad name', value: 'x' }] })).text).toContain('Nothing was changed');
    const reset = await call('set_tokens', { path: 'tokens.tree.json', reset: ['tw-color-accent'] });
    expect(reset.text).toContain('--tw-color-accent: #2f6f4f  [color]');
  });

  it('saves, lists, inserts and exports reusable components', async () => {
    const { call } = await connect();
    const site = {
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
    };
    writeFileSync(join(root, 'site.json'), JSON.stringify(site));
    const saved = await call('save_component', { path: 'site.json', branch: 'b_card' });
    expect(saved.isError).toBeFalsy();
    expect(saved.text).toContain('Saved component "Card"');
    expect(saved.text).toContain('title: text, badge: boolean');
    expect(saved.text).toContain('Saved the previous file as version');
    let doc = file('site.json');
    const def = doc.forest.components[0];
    expect(doc.forest.trees[0].root.children[0].instance).toEqual({ component: def.id });

    // A variant added by hand, then an instance that uses it on phones.
    def.variants = [{ name: 'stacked', styles: { [def.root.id]: { lg: { 'flex-direction': 'column' } } } }];
    writeFileSync(join(root, 'site.json'), JSON.stringify(doc));
    const ins = await call('insert_component', { path: 'site.json', component: 'card', props: { title: 'Hello', badge: 'true' }, variants: { 'mobile-portrait': 'stacked' }, keepVersion: false });
    expect(ins.isError).toBeFalsy();
    doc = file('site.json');
    const inst = doc.forest.trees[0].root.children[1];
    expect(inst.instance).toEqual({ component: def.id, props: { title: 'Hello', badge: 'true' }, variants: { 'mobile-portrait': 'stacked' } });
    expect(inst.styles['mobile-portrait']).toEqual({ 'flex-direction': 'column' });
    expect(JSON.stringify(inst.children)).toContain('Hello');

    expect((await call('insert_component', { path: 'site.json', component: 'Card', props: { nope: 'x' } })).text).toContain('has no prop nope');
    expect((await call('insert_component', { path: 'site.json', component: 'Card', variants: { lg: 'wide' } })).text).toContain('Variants: stacked');
    expect((await call('insert_component', { path: 'site.json', component: 'Nope' })).text).toContain('Components: Card');

    const list = await call('list_components', { path: 'site.json' });
    expect(list.text).toContain('Card (' + def.id + '), 2 in use');
    expect(list.text).toContain('variants: stacked');

    const out = await call('export_component', { path: 'site.json', component: 'Card', framework: 'react' });
    expect(out.isError).toBeFalsy();
    expect(out.text).toContain('Card: component "Card" as react');
    expect(out.text).toContain('variant = ""');
  });

  it('keeps every path inside the workspace', async () => {
    const { call } = await connect();
    const outside = await call('outline', { path: '../etc/passwd' });
    expect(outside.isError).toBe(true);
    expect(outside.text).toContain('outside the workspace');
    expect((await call('outline', { path: '/etc/hostname' })).text).toContain('outside the workspace');
    symlinkSync(tmpdir(), join(root, 'escape'));
    expect((await call('create_tree', { path: 'escape/x.tree.json' })).text).toContain('outside the workspace');
    // A broken symlink would be followed by the write, wherever it points.
    const target = join(mkdtempSync(join(tmpdir(), 'tw-out-')), 'pwned.json');
    symlinkSync(target, join(root, 'link.tree.json'));
    expect((await call('create_tree', { path: 'link.tree.json' })).text).toContain('broken symlink');
    expect(existsSync(target)).toBe(false);
  });

  it('writes nothing in read-only mode', async () => {
    const { call } = await connect(true);
    const r = await call('create_tree', { path: 'x.tree.json' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('read-only');
    expect((await call('create_tree', { template: 'blank' })).text).toContain('"format": "tree-weaver"');
  });

  it('returns edited documents instead of writing them in read-only mode', async () => {
    writeFileSync(join(root, 't.tree.json'), example('landing-page.tree.json'));
    const before = readFileSync(join(root, 't.tree.json'), 'utf8');
    const { call } = await connect(true);
    const r = await call('patch_tree', { path: 't.tree.json', ops: [{ op: 'insert', parent: '/', node: 'section' }] });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('"format": "tree-weaver"');
    const t = await call('set_tokens', { path: 't.tree.json', tokens: [{ name: 'brand', value: '#f00' }] });
    expect(t.isError).toBeFalsy();
    expect(readFileSync(join(root, 't.tree.json'), 'utf8')).toBe(before);
  });

  // Screenshots need Playwright and a Chromium build; skip where the machine has neither.
  const canScreenshot = (() => {
    try {
      createRequire(import.meta.url)('playwright');
    } catch {
      return false;
    }
    if (!process.env.TW_CHROMIUM_PATH && existsSync('/opt/pw-browsers/chromium')) process.env.TW_CHROMIUM_PATH = '/opt/pw-browsers/chromium';
    return !!process.env.TW_CHROMIUM_PATH || !!process.env.PLAYWRIGHT_BROWSERS_PATH;
  })();

  it.runIf(canScreenshot)('checks a rendered layout on each display', { timeout: 60000 }, async () => {
    const { call } = await connect();
    const r = await call('check_layout', { document: example('pricing-table.tree.json'), displays: ['lg', 'mobile-portrait'] });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.rendered).toBe(true);
    expect(r.text).toMatch(/mobile-portrait: 390×844, page 390×\d+/);
  });

  it.runIf(canScreenshot)('screenshots each display as a PNG', { timeout: 60000 }, async () => {
    const { call } = await connect();
    const r = await call('screenshot', { document: example('landing-page.tree.json'), displays: ['lg', 'mobile-portrait'] });
    expect(r.isError, r.text).toBeFalsy();
    const images = r.content.filter((c) => c.type === 'image');
    expect(images).toHaveLength(2);
    expect(Buffer.from(images[0].data!, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(r.text).toContain('mobile-portrait: 390px wide');
  });

  it('keeps a version before each patch, and diffs and restores it', async () => {
    const { call } = await connect();
    await call('create_tree', { path: 'home.json', template: 'landing', name: 'Home' });
    const original = readFileSync(join(root, 'home.json'), 'utf8');
    const r = await call('patch_tree', { path: 'home.json', label: 'add pricing', ops: [{ op: 'insert', parent: '/', node: { section: ['h2: Pricing'], name: 'Pricing' } }] });
    expect(r.text).toContain('restore_version');
    expect(existsSync(join(root, '.tree-weaver/home.json.versions.json'))).toBe(true);
    const list = await call('list_versions', { path: 'home.json' });
    expect(list.text).toContain('Before add pricing (automatic)');
    const diff = await call('diff_versions', { path: 'home.json' });
    expect(diff.text).toContain('+ Added Pricing');
    await call('save_version', { path: 'home.json', name: 'with pricing' });
    const restored = await call('restore_version', { path: 'home.json', version: '1' });
    expect(restored.isError).toBeFalsy();
    expect(readFileSync(join(root, 'home.json'), 'utf8')).toBe(original);
    const back = await call('diff_versions', { path: 'home.json', version: 'with pricing' });
    expect(back.text).toContain('- Removed Pricing');
    const bad = await call('restore_version', { path: 'home.json', version: 'nope' });
    expect(bad.isError).toBe(true);
    const both = await call('diff', { before: { path: 'home.json' }, after: { path: 'home.json' } });
    expect(both.text).toBe('No changes.');
  });

  it('keeps both of two parallel edits to one file', async () => {
    const { call } = await connect();
    await call('create_tree', { path: 'par.json', template: 'blank', name: 'Par' });
    const [a, b] = await Promise.all([
      call('patch_tree', { path: 'par.json', ops: [{ op: 'insert', parent: '/', node: 'p: from-a' }] }),
      call('patch_tree', { path: 'par.json', ops: [{ op: 'insert', parent: '/', node: 'p: from-b' }] }),
    ]);
    expect(a.isError).toBeFalsy();
    expect(b.isError).toBeFalsy();
    const text = readFileSync(join(root, 'par.json'), 'utf8');
    expect(text).toContain('from-a');
    expect(text).toContain('from-b');
  });
  it('writes an edit to another file in that file’s format, refusing one that can’t hold a forest', async () => {
    const { call } = await connect();
    await call('create_tree', { path: 'page.json', template: 'landing' });
    const r = await call('patch_tree', { path: 'page.json', ops: [{ op: 'setText', target: '/0/0', value: 'Hi' }], output: 'page.html' });
    expect(r.isError).toBeFalsy();
    expect(readFileSync(join(root, 'page.html'), 'utf8')).toMatch(/^<!doctype html>/);
    await call('create_tree', { path: 'site.forest.json', starter: 'dashboard' });
    const bad = await call('patch_tree', { path: 'site.forest.json', ops: [{ op: 'setText', target: '/0/0', value: 'Hi' }], output: 'site.html' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('holds one tree');
    expect(existsSync(join(root, 'site.html'))).toBe(false);
  });

  it('builds a page from a layout, swaps its parts and moves it to another layout', async () => {
    const { call } = await connect();
    const catalog = await call('catalog', { kind: 'parts' });
    expect(catalog.text).toContain('blog-sidebar');
    expect(catalog.text).toContain('header-masthead');
    expect((await call('create_tree', { path: 'blog.json', template: 'blog-sidebar' })).isError).toBeFalsy();
    const shown = await call('page_parts', { path: 'blog.json' });
    expect(shown.text).toContain('Layout blog-sidebar');
    const areas = (shown.structuredContent as { areas: { area: string; part: string; id: string }[] }).areas;
    expect(areas.map((a) => a.part)).toEqual(['header-classic', 'content-post-list', 'sidebar-widgets', 'footer-columns']);

    const swapped = await call('page_parts', { path: 'blog.json', action: 'swap', target: areas[2].id, part: 'sidebar-profile' });
    expect(swapped.isError).toBeFalsy();
    expect(swapped.text).toContain('Saved the previous file as version');
    const moved = await call('page_parts', { path: 'blog.json', action: 'layout', layout: 'portfolio', keepVersion: false });
    expect(moved.text).toContain('Removed sidebar-profile');
    expect((moved.structuredContent as { layout: string }).layout).toBe('portfolio');
    expect(file('blog.json').tree.root.children[0].type).toBe('layout:portfolio');

    expect((await call('page_parts', { path: 'blog.json', action: 'swap', target: areas[0].id, part: 'nope' })).text).toContain('No part "nope"');
    const notPart = await call('page_parts', { path: 'blog.json', action: 'swap', target: '/0', part: 'footer-simple' });
    expect(notPart.isError).toBe(true);
    expect(notPart.text).toContain('not a part');
    expect((await call('page_parts', { path: 'blog.json', action: 'layout', layout: 'nope' })).text).toContain('No page layout');
  });
});
