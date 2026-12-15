import { checkTree, findNode, isBranch, validateDocument, walk, type Branch } from '@tree-weaver/core';
import { exportComponent, exportTree } from '@tree-weaver/formats';
import { describe, expect, it } from 'vitest';
import {
  BLUEPRINTS,
  changePageLayout,
  findPageLayout,
  findPart,
  getPageLayout,
  getPart,
  getTemplate,
  PAGE_LAYOUTS,
  PART_SLOTS,
  PARTS,
  partOf,
  partsForSlot,
  swapPart,
  TEMPLATES,
  topHeading,
} from './index';

const problems = (root: Branch) => checkTree({ id: 't', name: 't', root, createdAt: '', updatedAt: '' }).issues.filter((i) => i.severity === 'error' || i.severity === 'warning');
const areaOf = (b: Branch) => b.styles.lg?.['grid-area'];

describe('parts', () => {
  it('have unique ids, a known slot, and at least two choices per slot', () => {
    expect(new Set(PARTS.map((p) => p.id)).size).toBe(PARTS.length);
    for (const slot of PART_SLOTS) expect(partsForSlot(slot.id).length, slot.id).toBeGreaterThanOrEqual(4);
    for (const p of PARTS) {
      const b = p.create();
      expect(partOf(b)).toBe(p);
      expect(b.name).toContain(p.label);
      expect(getPart(p.id)).toBe(p);
    }
  });

  it('are in the palette under Parts', () => {
    for (const p of PARTS) expect(BLUEPRINTS.find((b) => b.id === p.id)?.category).toBe('Parts');
    expect(new Set(BLUEPRINTS.map((b) => b.id)).size).toBe(BLUEPRINTS.length);
  });

  it.each(PARTS.map((p) => [p.id, p] as const))('%s is valid and has no errors on its own', (_id, p) => {
    const root: Branch = { kind: 'branch', id: 'root', tag: 'body', classes: [], attrs: {}, styles: {}, children: [p.create()] };
    const result = validateDocument({ format: 'tree-weaver', version: 1, tree: { name: 'Part', root: JSON.parse(JSON.stringify(root)) } });
    expect(result.errors).toEqual([]);
    expect(problems(root).filter((i) => i.rule !== 'heading-order' && i.rule !== 'single-h1')).toEqual([]);
  });

  it('heroes and content have one top heading, so their level can move as a whole', () => {
    for (const p of PARTS.filter((x) => x.slot === 'hero' || x.slot === 'content')) {
      const b = p.create();
      const top = topHeading(b)!;
      let count = 0;
      walk(b, (n) => void (isBranch(n) && n.tag === `h${top}` && count++));
      expect(count, p.id).toBe(1);
    }
  });

  it('makes fresh ids every time', () => {
    const a = getPart('header-classic')!.create();
    const b = getPart('header-classic')!.create();
    expect(a.id).not.toBe(b.id);
  });
});

describe('page layouts', () => {
  it('are tree templates in the Page layouts group', () => {
    for (const l of PAGE_LAYOUTS) {
      expect(getTemplate(l.id)?.group).toBe('Page layouts');
      expect(getPageLayout(l.id)).toBe(l);
    }
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  it.each(PAGE_LAYOUTS.map((l) => [l.id, l] as const))('%s is a valid tree that passes the layout checks', (_id, l) => {
    const tree = l.create('Mine');
    expect(tree.name).toBe('Mine');
    const result = validateDocument({ format: 'tree-weaver', version: 1, tree: JSON.parse(JSON.stringify(tree)) });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    const report = checkTree(tree);
    expect(report.issues.filter((i) => i.severity !== 'note')).toEqual([]);
    // One grid, one child per area, each placed in its area.
    const found = findPageLayout(tree.root)!;
    expect(found.layout).toBe(l);
    const kids = found.branch.children as Branch[];
    expect(kids.map(areaOf)).toEqual(l.areas.map((a) => a.area));
    expect(kids.map((k) => partOf(k)?.id)).toEqual(l.areas.map((a) => a.part));
    // Every area named in grid-template-areas has a part, on every display.
    for (const map of Object.values(l.grid)) {
      const named = new Set((map?.['grid-template-areas'] ?? '').match(/[\w-]+/g) ?? []);
      for (const name of named) expect(l.areas.some((a) => a.area === name), name).toBe(true);
    }
    // Exports render.
    expect(exportTree(tree, 'html')).toContain('grid-template-areas');
    expect(exportComponent(tree, { framework: 'react' }).files.length).toBeGreaterThan(0);
  });

  it('takes other parts per area', () => {
    const tree = getPageLayout('blog-sidebar')!.create('Blog', { header: 'header-centered', aside: 'sidebar-profile' });
    const kids = findPageLayout(tree.root)!.branch.children as Branch[];
    expect(kids.map((k) => partOf(k)?.id)).toEqual(['header-centered', 'content-post-list', 'sidebar-profile', 'footer-columns']);
    expect(() => getPageLayout('blog-sidebar')!.create('Blog', { header: 'footer-simple' })).toThrow(/doesn't fit/);
  });
});

describe('swapPart', () => {
  it('replaces a part in place, keeping its grid area and heading level', () => {
    const tree = getPageLayout('saas')!.create();
    const gridNode = findPageLayout(tree.root)!.branch;
    const hero = gridNode.children[1] as Branch;
    expect(topHeading(hero)).toBe(1);
    const { root, branch } = swapPart(tree.root, hero.id, 'hero-split');
    expect(partOf(branch)?.id).toBe('hero-split');
    expect(areaOf(branch)).toBe('hero');
    expect(topHeading(branch)).toBe(1);
    expect(findNode(root, hero.id)).toBeNull();
    expect((findNode(root, gridNode.id) as Branch).children[1]).toBe(branch);
  });

  it('every part of a slot swaps into every layout without errors', () => {
    for (const l of PAGE_LAYOUTS) {
      const tree = l.create();
      const kids = findPageLayout(tree.root)!.branch.children as Branch[];
      for (const [i, area] of l.areas.entries()) {
        for (const alt of partsForSlot(area.slot)) {
          const { root } = swapPart(tree.root, kids[i].id, alt.id);
          const errs = problems(root).filter((x) => x.severity === 'error');
          expect(errs, `${l.id}/${area.area} → ${alt.id}`).toEqual([]);
        }
      }
    }
  });

  it('matches the first heading of the part it replaces', () => {
    // Blog content starts with an h1 (the page has no hero); a swapped-in grid does too.
    const tree = getPageLayout('blog-sidebar')!.create();
    const main = (findPageLayout(tree.root)!.branch.children as Branch[])[1];
    expect(topHeading(main)).toBe(1);
    const { branch } = swapPart(tree.root, main.id, 'content-gallery');
    expect(topHeading(branch)).toBe(1);
    const levels: number[] = [];
    walk(branch, (n) => isBranch(n) && /^h\d$/.test(n.tag) && levels.push(Number(n.tag[1])));
    expect(Math.max(...levels)).toBeLessThanOrEqual(3);
  });

  it('finds the part around a node', () => {
    const tree = getPageLayout('docs')!.create();
    const header = (findPageLayout(tree.root)!.branch.children as Branch[])[0];
    let deep = '';
    walk(header, (n) => void (n.kind === 'leaf' && !deep && (deep = n.id)));
    expect(findPart(tree.root, deep)?.part.id).toBe('header-search');
    expect(findPart(tree.root, tree.root.id)).toBeNull();
    expect(findPageLayout(tree.root, deep)?.layout.id).toBe('docs');
  });

  it('refuses unknown parts and the root', () => {
    const tree = getPageLayout('story')!.create();
    expect(() => swapPart(tree.root, tree.root.id, 'header-classic')).toThrow(/root/);
    expect(() => swapPart(tree.root, 'nope', 'header-classic')).toThrow(/No branch/);
    const header = (findPageLayout(tree.root)!.branch.children as Branch[])[0];
    expect(() => swapPart(tree.root, header.id, 'nope')).toThrow(/No part/);
  });
});

describe('changePageLayout', () => {
  it('moves parts into the new layout by slot, adds missing ones and reports removed ones', () => {
    const tree = getPageLayout('blog-sidebar')!.create();
    const gridNode = findPageLayout(tree.root)!.branch;
    const [header, main, aside, footer] = gridNode.children as Branch[];
    const { root, added, removed } = changePageLayout(tree.root, gridNode.id, 'portfolio');
    const next = findPageLayout(root)!;
    expect(next.layout.id).toBe('portfolio');
    const kids = next.branch.children as Branch[];
    expect(kids.map(areaOf)).toEqual(['header', 'hero', 'main', 'footer']);
    // Header, content and footer are the same branches; the hero is new; the sidebar is gone.
    expect(kids[0].id).toBe(header.id);
    expect(kids[2].id).toBe(main.id);
    expect(kids[3].id).toBe(footer.id);
    expect(added.map((p) => p.id)).toEqual(['hero-intro']);
    expect(removed.map((b) => b.id)).toEqual([aside.id]);
    expect(checkTree({ ...tree, root }).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('moves headings so the page keeps one h1', () => {
    for (const from of PAGE_LAYOUTS) {
      for (const to of PAGE_LAYOUTS) {
        const tree = from.create();
        const { root } = changePageLayout(tree.root, findPageLayout(tree.root)!.branch.id, to.id);
        const h1s: string[] = [];
        walk(root, (n) => void (isBranch(n) && n.tag === 'h1' && h1s.push(n.id)));
        expect(h1s.length, `${from.id} → ${to.id}`).toBe(1);
      }
    }
  });

  it('keeps both sidebars when the new layout has two', () => {
    const tree = getPageLayout('blog-sidebar')!.create();
    const gridNode = findPageLayout(tree.root)!.branch;
    const { root, added } = changePageLayout(tree.root, gridNode.id, 'docs');
    const kids = findPageLayout(root)!.branch.children as Branch[];
    expect(kids.map((k) => partOf(k)?.id)).toEqual(['header-classic', 'content-post-list', 'sidebar-widgets', 'sidebar-toc', 'footer-columns']);
    expect(added.map((p) => p.id)).toEqual(['sidebar-toc']);
  });

  it('round-trips: back to the first layout restores the same areas', () => {
    const tree = getPageLayout('magazine')!.create();
    const gridNode = findPageLayout(tree.root)!.branch;
    const there = changePageLayout(tree.root, gridNode.id, 'business').root;
    const back = changePageLayout(there, gridNode.id, 'magazine').root;
    expect((findPageLayout(back)!.branch.children as Branch[]).map(areaOf)).toEqual(getPageLayout('magazine')!.areas.map((a) => a.area));
  });
});
