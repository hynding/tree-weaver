import { checkTree, createBranch, createForest, findNode, insertNode, isBranch, removeNode, saveComponent, syncInstances, text, validateDocument, walk, type Branch, type Forest } from '@tree-weaver/core';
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
  pageAreas,
  placeInPageLayout,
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

describe('review fixes', () => {
  const forestWith = (layoutId: string) => {
    const tree = getPageLayout(layoutId)!.create();
    return createForest('F', [tree]);
  };
  const gridOf = (forest: Forest) => findPageLayout(forest.trees[0].root)!.branch;
  const asInstance = (forest: Forest, area: string) => {
    const child = (gridOf(forest).children as Branch[]).find((c) => areaOf(c) === area)!;
    return saveComponent(forest, forest.trees[0].id, child.id, `Saved ${area}`)!.forest;
  };
  const h1Count = (root: Branch) => {
    let n = 0;
    walk(root, (x) => void (isBranch(x) && x.tag === 'h1' && n++));
    return n;
  };

  it('places component instances through a wrapper that survives syncing', () => {
    let forest = asInstance(forestWith('blog-sidebar'), 'aside');
    const grid = gridOf(forest);
    const { root } = changePageLayout(forest.trees[0].root, grid.id, 'docs');
    forest = syncInstances({ ...forest, trees: [{ ...forest.trees[0], root }] });
    const areasNow = pageAreas(findPageLayout(forest.trees[0].root)!.branch);
    const sidebar = areasNow.find((a) => a.content.kind === 'branch' && a.content.instance)!;
    expect(sidebar.node.kind === 'branch' && sidebar.node.type).toBe('layout-area');
    expect(['nav', 'toc']).toContain(sidebar.area);
    expect(areasNow.every((a) => a.area)).toBe(true);
    expect(sidebar.part?.id).toBe('sidebar-widgets');
    expect(validateDocument({ format: 'tree-weaver', version: 1, forest: JSON.parse(JSON.stringify(forest)) }).errors).toEqual([]);
  });

  it('keeps one h1 when an instance holds one that cannot move', () => {
    const forest = asInstance(forestWith('blog-sidebar'), 'main');
    const { root } = changePageLayout(forest.trees[0].root, gridOf(forest).id, 'magazine');
    expect(h1Count(syncInstances({ ...forest, trees: [{ ...forest.trees[0], root }] }).trees[0].root)).toBe(1);
  });

  it('refuses to swap inside a component instance, or a branch that is not a part', () => {
    const forest = asInstance(forestWith('saas'), 'hero');
    const root = forest.trees[0].root;
    const inst = (gridOf(forest).children as Branch[]).find((c) => c.instance)!;
    const inside = inst.children.find(isBranch)!;
    expect(() => swapPart(root, inside.id, 'hero-split')).toThrow(/component instance/);
    expect(() => swapPart(root, gridOf(forest).id, 'footer-simple')).toThrow(/not a part/);
    // The instance itself can be swapped for a plain part.
    expect(partOf(swapPart(root, inst.id, 'hero-split').branch)?.id).toBe('hero-split');
  });

  it('gives inserted parts an area: a free one of their slot, or a new row before the footer', () => {
    const tree = getPageLayout('business')!.create();
    const grid = findPageLayout(tree.root)!.branch;
    // A section added at the end goes in before the footer, in a full-width row.
    let root = insertNode(tree.root, grid.id, getPart('section-pricing')!.create());
    const added = (findNode(root, grid.id) as Branch).children.at(-1)!;
    root = placeInPageLayout(root, added.id);
    let g = findNode(root, grid.id) as Branch;
    const kids = g.children as Branch[];
    expect(partOf(kids.at(-1))?.slot).toBe('footer');
    expect(areaOf(kids.at(-2)!)).toBe('section');
    const rowsNow = g.styles.lg!['grid-template-areas']!.match(/"[^"]*"/g)!;
    expect(rowsNow.at(-2)).toBe('"section"');
    expect(checkTree({ ...tree, root }).issues.filter((i) => i.severity === 'error' || i.severity === 'warning')).toEqual([]);

    // On a page with gutters, a second sidebar takes the content columns, not a gutter.
    const blog = getPageLayout('blog-sidebar')!.create();
    const bgrid = findPageLayout(blog.root)!.branch;
    const side = getPart('sidebar-profile')!.create();
    root = placeInPageLayout(insertNode(blog.root, bgrid.id, side, 3), side.id);
    g = findNode(root, bgrid.id) as Branch;
    expect(g.styles.lg!['grid-template-areas']).toContain('". sidebar sidebar ."');
    expect(g.styles.tablet!['grid-template-areas']).toContain('". sidebar ."');

    // A free area of the slot is used first.
    const saas = getPageLayout('saas')!.create();
    const sgrid = findPageLayout(saas.root)!.branch;
    const logos = (sgrid.children as Branch[]).find((c) => areaOf(c) === 'logos')!;
    root = removeNode(saas.root, logos.id);
    const strip = getPart('section-logos')!.create();
    root = placeInPageLayout(insertNode(root, sgrid.id, strip, 2), strip.id);
    expect(areaOf(findNode(root, strip.id) as Branch)).toBe('logos');
  });

  it('keeps text and other branches when the layout changes, and matches parts to their own areas', () => {
    const tree = getPageLayout('business')!.create();
    const grid = findPageLayout(tree.root)!.branch;
    const kids = grid.children as Branch[];
    // Remove the numbers band; add a note and a text leaf.
    let root = removeNode(tree.root, kids[3].id);
    root = insertNode(root, grid.id, createBranch({ tag: 'p', children: [text('A note')] }), 1);
    root = insertNode(root, grid.id, text('Loose text'), 1);
    const { root: next, removed, added } = changePageLayout(root, grid.id, 'saas');
    const listed = pageAreas(findNode(next, grid.id) as Branch);
    expect(listed.filter((a) => a.part?.id === 'section-features').map((a) => a.area)).toEqual(['features']);
    expect(listed.some((a) => a.content.kind === 'branch' && a.content.tag === 'p')).toBe(true);
    expect(listed.some((a) => a.content.kind === 'leaf')).toBe(true);
    expect(listed.every((a) => a.area)).toBe(true);
    expect(partOf(listed.at(-1)!.content)?.slot).toBe('footer');
    expect(removed).toEqual([]);
    expect(added.map((p) => p.id)).toEqual(['section-faq']);
    expect(checkTree({ ...tree, root: next }).issues.filter((i) => i.severity === 'error')).toEqual([]);

    // A part goes to the area it is the default for before any other free area.
    const local = getPageLayout('local')!.create();
    const lgrid = findPageLayout(local.root)!.branch;
    const moved = pageAreas(findNode(changePageLayout(local.root, lgrid.id, 'business').root, lgrid.id) as Branch);
    expect(moved.find((a) => a.part?.id === 'section-testimonials')?.area).toBe('testimonials');
  });

  it('keeps phone margins the same for bands and content', () => {
    for (const l of PAGE_LAYOUTS) {
      const cols = l.grid.lg!['grid-template-columns']!;
      if (cols.includes(' ')) {
        expect(cols.startsWith('minmax(0, 1fr)'), l.id).toBe(true);
        expect(l.grid.tablet?.['column-gap']).toBe('var(--tw-space-3, 1rem)');
      }
      expect(l.grid.lg!['min-height']).toBeUndefined();
    }
  });
});
