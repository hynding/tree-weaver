import {
  createBranch,
  createLeaf,
  createTree,
  findNode,
  findParent,
  instanceRoleIn,
  isBranch,
  text,
  updateNode,
  type Branch,
  type BranchInit,
  type DisplayId,
  type DisplayStyles,
  type StyleMap,
  type Tree,
  type TreeNode,
} from '@tree-weaver/core';

/**
 * Page layouts and the parts they are made of, modelled on the page structures that popular
 * WordPress themes and well-known sites use: the classic blog with a sidebar, the magazine
 * front page, the business and SaaS landing pages, portfolios, documentation, shops, listings,
 * long-form stories and local businesses.
 *
 * A **page layout** is a tree whose body holds one CSS grid with named areas (`header`, `main`,
 * `aside`, `footer` …), one area per part, rearranged per display. A **part** is a ready-made
 * branch for one slot of a page: a header, a hero, the main content, a sidebar, a section band or
 * a footer. Parts of the same slot are interchangeable: `swapPart` replaces one with another in
 * place (keeping its grid area), and `changePageLayout` moves a page's parts into another layout.
 *
 * Parts mark themselves with `type: "part:<id>"` and the layout grid with `type: "layout:<id>"`,
 * so a tree saved, exported and imported again can still be swapped. Styles are inline and use the
 * Weaver Basic tokens with fallbacks (`var(--tw-space-3, 1rem)`), so parts look right in any forest
 * and follow its tokens where it has them.
 */

export type PartSlot = 'header' | 'hero' | 'content' | 'sidebar' | 'section' | 'footer';

export interface PartSlotInfo {
  id: PartSlot;
  label: string;
  /** Plural, for lists and tabs. */
  plural: string;
  glyph: string;
  description: string;
}

export const PART_SLOTS: readonly PartSlotInfo[] = [
  { id: 'header', label: 'Header', plural: 'Headers', glyph: '▔', description: 'Site title, navigation and actions at the top of the page' },
  { id: 'hero', label: 'Hero', plural: 'Heroes', glyph: '★', description: 'The first, full-width band under the header, with the page title' },
  { id: 'content', label: 'Content', plural: 'Content', glyph: '¶', description: 'The main area: posts, an article, products, a gallery' },
  { id: 'sidebar', label: 'Sidebar', plural: 'Sidebars', glyph: '◧', description: 'A column beside the content: widgets, navigation, filters' },
  { id: 'section', label: 'Section', plural: 'Sections', glyph: '▭', description: 'A full-width band: features, testimonials, pricing, a call to action' },
  { id: 'footer', label: 'Footer', plural: 'Footers', glyph: '▁', description: 'Links, sign-up and the small print at the bottom of the page' },
];

export interface Part {
  id: string;
  slot: PartSlot;
  label: string;
  description: string;
  /** The kind of theme or site the part is modelled on, for people browsing the gallery. */
  inspiration: string;
  create(): Branch;
}

export interface LayoutArea {
  /** The grid area name (unique in the layout). */
  area: string;
  slot: PartSlot;
  /** The part the layout starts with. */
  part: string;
  /** Level of the part's first heading in this layout, when it differs from the part's own (e.g. 1 on pages without a hero). */
  headingTop?: number;
}

export interface PageLayout {
  id: string;
  label: string;
  description: string;
  inspiration: string;
  /** The areas, in document order (the order screen readers and phones follow). */
  areas: LayoutArea[];
  /** The page grid's styles: columns and `grid-template-areas` per display. */
  grid: DisplayStyles;
  /** A new tree with the layout's parts, or other parts of the same slots by area. */
  create(name?: string, parts?: Record<string, string>): Tree;
}

/* --------------------------------------------------------------- helpers */

export const PART_TYPE_PREFIX = 'part:';
export const LAYOUT_TYPE_PREFIX = 'layout:';

const SPACE = ['0.25rem', '0.5rem', '1rem', '1.5rem', '3rem'];
/** A Weaver Basic space token with its default as the fallback. */
const s = (n: 1 | 2 | 3 | 4 | 5) => `var(--tw-space-${n}, ${SPACE[n - 1]})`;
const C = {
  text: 'var(--tw-color-text, #1f2328)',
  muted: 'var(--tw-color-muted, #59636e)',
  surface: 'var(--tw-color-surface, #ffffff)',
  canvas: 'var(--tw-color-canvas, #f6f8fa)',
  border: 'var(--tw-color-border, #d1d9e0)',
  accent: 'var(--tw-color-accent, #2f6f4f)',
  onAccent: 'var(--tw-color-accent-contrast, #ffffff)',
  radius: 'var(--tw-radius, 10px)',
  display: 'var(--tw-font-display, Georgia, serif)',
};
const line = `1px solid ${C.border}`;

type Extra = Omit<BranchInit, 'tag' | 'styles' | 'children'>;
const el = (tag: string, styles: DisplayStyles = {}, children: TreeNode[] = [], extra: Extra = {}): Branch => createBranch({ tag, styles, children, ...extra });
const txt = (tag: string, value: string, styles: DisplayStyles = {}, extra: Extra = {}): Branch => el(tag, styles, [text(value)], extra);
const lg = (styles: StyleMap): DisplayStyles => ({ lg: styles });

/** A centered, width-limited wrapper. */
const wrap = (children: TreeNode[], max = '1200px', styles: StyleMap = {}): Branch =>
  el('div', lg({ width: `min(100% - 2rem, ${max})`, 'margin-inline': 'auto', ...styles }), children, { name: 'Container' });
/** A full-width band with a container inside. */
const band = (tag: string, name: string, styles: DisplayStyles, children: TreeNode[], max?: string): Branch =>
  el(tag, { ...styles, lg: { 'padding-block': s(5), ...styles.lg } }, [wrap(children, max)], { name });
const row = (children: TreeNode[], styles: StyleMap = {}, small: DisplayStyles = {}): Branch =>
  el('div', { lg: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: s(3), ...styles }, ...small }, children, { name: 'Row' });
const stack = (children: TreeNode[], styles: StyleMap = {}): Branch => el('div', lg({ display: 'flex', 'flex-direction': 'column', gap: s(2), ...styles }), children, { name: 'Stack' });
/** A responsive grid: `cols` on desktop, `tablet` on tablets, one column on portrait phones. */
const grid = (cols: string, children: TreeNode[], tablet = 'repeat(2, minmax(0, 1fr))', name = 'Grid', extra: StyleMap = {}): Branch =>
  el('div', { lg: { display: 'grid', 'grid-template-columns': cols, gap: s(4), ...extra }, tablet: { 'grid-template-columns': tablet }, 'mobile-portrait': { 'grid-template-columns': 'minmax(0, 1fr)' } }, children, { name });

const link = (label: string, styles: StyleMap = {}): Branch => txt('a', label, lg({ color: 'inherit', 'text-decoration': 'none', ...styles }), { attrs: { href: '#' } });
const brand = (label = 'Site title', styles: StyleMap = {}): Branch =>
  txt('a', label, lg({ 'font-family': C.display, 'font-size': '1.375rem', 'font-weight': '700', color: C.text, 'text-decoration': 'none', ...styles }), { name: 'Site title', attrs: { href: '#' } });
const menu = (labels: string[], styles: StyleMap = {}, small: DisplayStyles = {}): Branch =>
  el('nav', { lg: { display: 'flex', 'flex-wrap': 'wrap', gap: s(4), ...styles }, ...small }, labels.map((l) => link(l)), { name: 'Menu', attrs: { 'aria-label': 'Main' } });
const button = (label: string, primary = true, styles: StyleMap = {}): Branch =>
  txt(
    'a',
    label,
    lg({
      display: 'inline-block',
      padding: `${s(2)} ${s(4)}`,
      'border-radius': C.radius,
      'text-decoration': 'none',
      'font-weight': '600',
      border: `1px solid ${primary ? C.accent : C.border}`,
      background: primary ? C.accent : C.surface,
      color: primary ? C.onAccent : C.text,
      ...styles,
    }),
    { name: 'Button', type: 'button', attrs: { href: '#' } },
  );
const muted = (value: string, styles: StyleMap = {}): Branch => txt('p', value, lg({ color: C.muted, margin: '0', ...styles }));
const p = (value: string, styles: StyleMap = {}): Branch => txt('p', value, lg({ margin: '0', ...styles }));
const h = (level: number, value: string, styles: StyleMap = {}): Branch => txt(`h${level}`, value, lg({ margin: '0', ...styles }));
const eyebrow = (value: string): Branch => txt('p', value, lg({ margin: '0', color: C.accent, 'font-size': '0.8125rem', 'font-weight': '700', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' }));
/** A placeholder photo that fills its box's width. */
const photo = (seed: string, w: number, hgt: number, alt: string): TreeNode =>
  createLeaf(`https://picsum.photos/seed/tw-${seed}/${w}/${hgt}`, 'image', { alt, width: String(w), height: String(hgt) });
/** A photo in a box with rounded corners. */
const framed = (seed: string, w: number, hgt: number, alt: string, styles: StyleMap = {}): Branch =>
  el('div', lg({ overflow: 'hidden', 'border-radius': C.radius, 'line-height': '0', ...styles }), [photo(seed, w, hgt, alt)], { name: 'Photo' });
const card = (children: TreeNode[], styles: StyleMap = {}, tag = 'article'): Branch =>
  el(tag, lg({ display: 'flex', 'flex-direction': 'column', gap: s(2), background: C.surface, border: line, 'border-radius': C.radius, padding: s(4), ...styles }), children, { name: 'Card' });
/** A small colored square standing in for an icon. */
const icon = (): Branch => el('div', lg({ width: '2.5rem', height: '2.5rem', 'border-radius': C.radius, background: C.accent, opacity: '0.85' }), [], { name: 'Icon', attrs: { 'aria-hidden': 'true' } });
const field = (label: string, type = 'text'): Branch =>
  el('input', lg({ flex: '1 1 12rem', 'min-width': '0', padding: s(2), border: line, 'border-radius': C.radius, font: 'inherit', background: C.surface, color: C.text }), [], {
    name: 'Field',
    attrs: { type, placeholder: label, 'aria-label': label },
  });
const submit = (label: string): Branch =>
  txt('button', label, lg({ padding: `${s(2)} ${s(4)}`, border: `1px solid ${C.accent}`, 'border-radius': C.radius, background: C.accent, color: C.onAccent, font: 'inherit', 'font-weight': '600', cursor: 'pointer' }), {
    name: 'Button',
    attrs: { type: 'submit' },
  });
const form = (children: TreeNode[], label: string, styles: StyleMap = {}): Branch =>
  el('form', lg({ display: 'flex', 'flex-wrap': 'wrap', gap: s(2), ...styles }), children, { name: 'Form', attrs: { role: 'search', 'aria-label': label } });
const signup = (label = 'Email address', action = 'Subscribe'): Branch =>
  el('form', lg({ display: 'flex', 'flex-wrap': 'wrap', gap: s(2), 'max-width': '28rem' }), [field(label, 'email'), submit(action)], { name: 'Sign-up form', attrs: { 'aria-label': 'Sign up' } });
const list = (items: TreeNode[], styles: StyleMap = {}): Branch =>
  el('ul', lg({ 'list-style': 'none', margin: '0', padding: '0', display: 'flex', 'flex-direction': 'column', gap: s(2), ...styles }), items.map((i) => el('li', {}, [i])), { name: 'List' });
const meta = (value: string): Branch => muted(value, { 'font-size': '0.875rem' });
const tag = (label: string): Branch =>
  txt('a', label, lg({ display: 'inline-block', padding: `${s(1)} ${s(3)}`, border: line, 'border-radius': '999px', 'font-size': '0.875rem', color: C.text, 'text-decoration': 'none', background: C.surface }), { attrs: { href: '#' } });

const POSTS = [
  ['How we planted a garden in one weekend', 'Gardening'],
  ['Ten small habits for a calmer morning', 'Lifestyle'],
  ['The quiet craft of making things by hand', 'Craft'],
  ['A beginner’s guide to slow travel', 'Travel'],
];

function part(id: string, slot: PartSlot, label: string, inspiration: string, description: string, build: () => Branch): Part {
  return {
    id,
    slot,
    label,
    inspiration,
    description,
    create: () => {
      const b = build();
      b.type = PART_TYPE_PREFIX + id;
      b.name = `${PART_SLOTS.find((x) => x.id === slot)!.label} · ${label}`;
      return b;
    },
  };
}

/* ---------------------------------------------------------------- headers */

const headerShell = (children: TreeNode[], styles: DisplayStyles = {}): Branch =>
  el('header', { ...styles, lg: { background: C.surface, 'border-bottom': line, ...styles.lg } }, children);

const HEADERS: Part[] = [
  part('header-classic', 'header', 'Classic', 'Lightweight multipurpose themes', 'Site title on the left, menu on the right; stacks on portrait phones', () =>
    headerShell([wrap([row([brand(), menu(['Home', 'Blog', 'About', 'Contact'])], { 'justify-content': 'space-between', 'padding-block': s(3) }, { 'mobile-portrait': { 'flex-direction': 'column', 'align-items': 'flex-start', gap: s(2) } })])]),
  ),
  part('header-centered', 'header', 'Centered', 'Personal blog and recipe themes', 'Large centered site title and tagline over a centered menu', () =>
    headerShell([
      wrap([
        stack(
          [
            brand('Site title', { 'font-size': '2.25rem' }),
            muted('A tagline that says what this site is about'),
            menu(['Home', 'Recipes', 'Journal', 'About', 'Contact'], { 'justify-content': 'center', 'padding-top': s(3), 'border-top': line, width: '100%' }),
          ],
          { 'align-items': 'center', 'text-align': 'center', 'padding-block': s(4) },
        ),
      ]),
    ]),
  ),
  part('header-split', 'header', 'Split menu', 'Boutique hotel and wedding themes', 'Menu split around a centered site title; title on top on phones', () => {
    const half = (labels: string[], justify: string) => menu(labels, { 'justify-content': justify }, { 'mobile-portrait': { 'justify-content': 'center' } });
    const g = el(
      'div',
      {
        lg: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) auto minmax(0, 1fr)', 'align-items': 'center', gap: s(4), 'padding-block': s(4) },
        'mobile-portrait': { 'grid-template-columns': 'minmax(0, 1fr)', 'justify-items': 'center', gap: s(2) },
      },
      [half(['Rooms', 'Dining', 'Spa'], 'flex-end'), brand('Site title', { 'font-size': '1.75rem', 'letter-spacing': '0.04em' }), half(['Events', 'Gallery', 'Book'], 'flex-start')],
      { name: 'Split' },
    );
    // On phones the title comes first.
    g.children[1].kind === 'branch' && (g.children[1].styles['mobile-portrait'] = { order: '-1' });
    return headerShell([wrap([g])]);
  }),
  part('header-masthead', 'header', 'Masthead', 'News and magazine themes', 'Date bar, large masthead title and a full-width section menu', () =>
    headerShell([
      el('div', lg({ background: C.text, color: C.surface, 'font-size': '0.8125rem' }), [wrap([row([txt('span', 'Monday, 1 January'), row([link('Subscribe'), link('Sign in')], { gap: s(3) })], { 'justify-content': 'space-between', 'padding-block': s(1) })])], {
        name: 'Top bar',
      }),
      wrap([stack([brand('The Daily Grove', { 'font-size': 'clamp(2rem, 7vw, 3rem)', 'letter-spacing': '-0.02em' }), muted('Independent news, culture and ideas')], { 'align-items': 'center', 'text-align': 'center', 'padding-block': s(4) })], '1200px'),
      el('div', lg({ 'border-top': `3px solid ${C.text}`, 'border-bottom': line }), [
        wrap([menu(['World', 'Politics', 'Business', 'Tech', 'Culture', 'Sport', 'Opinion'], { 'justify-content': 'center', 'padding-block': s(2), 'font-weight': '600' }, { 'mobile-portrait': { gap: s(3), 'justify-content': 'flex-start' } })]),
      ], { name: 'Section menu' }),
    ], { lg: { 'border-bottom': 'none' } }),
  ),
  part('header-cta', 'header', 'With button', 'SaaS and startup sites', 'Site title, menu and a call-to-action button', () =>
    headerShell([
      wrap([
        row(
          [brand('Product'), menu(['Features', 'Pricing', 'Customers', 'Docs'], { 'margin-left': 'auto' }, { tablet: { display: 'none' } }), row([link('Sign in'), button('Start free')], { gap: s(3) }, { tablet: { 'margin-left': 'auto' } })],
          { 'padding-block': s(3), gap: s(5) },
          { 'mobile-portrait': { gap: s(3) } },
        ),
      ]),
    ]),
  ),
  part('header-search', 'header', 'With search', 'Shop, marketplace and documentation sites', 'Site title, a wide search field and account links', () =>
    headerShell([
      wrap([
        row(
          [brand('Market'), form([field('Search products, places and more', 'search'), submit('Search')], 'Site', { flex: '1 1 20rem' }), row([link('Account'), link('Cart (0)')], { gap: s(3) })],
          { 'padding-block': s(3) },
          { 'mobile-portrait': { 'flex-direction': 'column', 'align-items': 'stretch' } },
        ),
      ]),
    ]),
  ),
  part('header-minimal', 'header', 'Minimal', 'Portfolio and long-form writing sites', 'Just the name and one or two links, no border', () =>
    el('header', lg({ background: 'transparent' }), [wrap([row([brand('Your Name', { 'font-size': '1.125rem' }), menu(['Work', 'About'], { 'margin-left': 'auto', gap: s(3) })], { 'padding-block': s(4) })])]),
  ),
];

/* ----------------------------------------------------------------- heroes */

const HEROES: Part[] = [
  part('hero-centered', 'hero', 'Centered', 'SaaS and app landing pages', 'Centered headline, intro, two buttons and a wide screenshot', () =>
    band('section', 'Hero', lg({ background: C.canvas, 'text-align': 'center' }), [
      stack(
        [
          eyebrow('New: version 2.0 is here'),
          h(1, 'The simplest way to run your whole team', { 'font-size': 'clamp(2rem, 5vw, 3.5rem)', 'line-height': '1.1' }),
          muted('Plan, track and ship work in one place. Free for small teams, fair for everyone else.', { 'font-size': '1.125rem', 'max-width': '40rem' }),
          row([button('Start free'), button('Book a demo', false)], { 'justify-content': 'center' }),
        ],
        { 'align-items': 'center', gap: s(3) },
      ),
      framed('app', 1600, 900, 'The product dashboard', { 'margin-top': s(5), border: line, 'box-shadow': '0 20px 50px rgba(0, 0, 0, 0.12)' }),
    ]),
  ),
  part('hero-split', 'hero', 'Split', 'Business and agency themes', 'Headline and buttons beside a photo; stacks on tablets', () =>
    band('section', 'Hero', lg({ background: C.canvas }), [
      grid(
        'minmax(0, 1fr) minmax(0, 1fr)',
        [
          stack([eyebrow('Consulting for growing companies'), h(1, 'Grow your business with a team that cares', { 'font-size': 'clamp(2rem, 4vw, 3rem)', 'line-height': '1.15' }), muted('We help small businesses plan, build and market what they make, from the first idea to the hundredth customer.', { 'font-size': '1.125rem' }), row([button('Get a quote'), button('Our work', false)])], { gap: s(3) }),
          framed('team', 1200, 900, 'Our team at work'),
        ],
        'minmax(0, 1fr)',
        'Split',
        { 'align-items': 'center', gap: s(5) },
      ),
    ]),
  ),
  part('hero-cover', 'hero', 'Cover image', 'Block themes, restaurants and travel sites', 'Large photo background with the title on a dark overlay', () =>
    el(
      'section',
      {
        lg: {
          'background-color': '#1c2420',
          'background-image': 'linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), url(https://picsum.photos/seed/tw-cover/1920/1080)',
          'background-size': 'cover',
          'background-position': 'center',
          color: '#ffffff',
          'padding-block': '8rem',
          'text-align': 'center',
        },
        'mobile-portrait': { 'padding-block': '5rem' },
      },
      [
        wrap(
          [
            stack(
              [
                h(1, 'Seasonal food, made with care', { 'font-size': 'clamp(2.25rem, 6vw, 4rem)', 'line-height': '1.1', color: '#ffffff' }),
                p('Open for lunch and dinner, Tuesday to Sunday', { 'font-size': '1.25rem', color: '#ffffff' }),
                row([button('Book a table', true, { background: '#ffffff', color: '#1c2420', border: '1px solid #ffffff' })], { 'justify-content': 'center' }),
              ],
              { 'align-items': 'center', gap: s(3) },
            ),
          ],
          '800px',
        ),
      ],
      { name: 'Hero' },
    ),
  ),
  part('hero-featured-posts', 'hero', 'Featured posts', 'News and magazine themes', 'One large lead story beside four smaller ones', () => {
    const small = (i: number) => {
      const [title, cat] = POSTS[i];
      return el('article', lg({ display: 'flex', 'flex-direction': 'column', gap: s(1) }), [framed(`small-${i}`, 600, 400, cat), eyebrow(cat), h(2, title, { 'font-size': '1.0625rem', 'line-height': '1.3' })], { name: 'Story' });
    };
    return band('section', 'Featured stories', lg({ 'padding-block': s(4) }), [
      h(1, 'Top stories', { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', 'clip-path': 'inset(50%)' }),
      el(
        'div',
        {
          lg: { display: 'grid', 'grid-template-columns': 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)', gap: s(4) },
          tablet: { 'grid-template-columns': 'repeat(2, minmax(0, 1fr))' },
          'mobile-portrait': { 'grid-template-columns': 'minmax(0, 1fr)' },
        },
        [
          el(
            'article',
            { lg: { 'grid-row': 'span 2', display: 'flex', 'flex-direction': 'column', gap: s(2) }, tablet: { 'grid-column': '1 / -1', 'grid-row': 'auto' } },
            [framed('lead', 1200, 800, 'A field at sunrise'), eyebrow('Feature'), h(2, 'The long road back: how one town rebuilt itself', { 'font-size': 'clamp(1.5rem, 3vw, 2.25rem)', 'line-height': '1.15' }), muted('Ten years after the flood, the people of a river town tell the story of what they lost and what they made.')],
            { name: 'Lead story' },
          ),
          small(0),
          small(1),
          small(2),
          small(3),
        ],
        { name: 'Story grid' },
      ),
    ]);
  }),
  part('hero-intro', 'hero', 'Big statement', 'Portfolio and creative studio sites', 'One large line of type introducing the person or studio', () =>
    band('section', 'Hero', lg({ 'padding-block': '6rem' }), [
      stack(
        [
          h(1, 'I design brands, books and websites for people who make things.', { 'font-size': 'clamp(2rem, 5vw, 4rem)', 'line-height': '1.1', 'letter-spacing': '-0.02em', 'max-width': '18ch' }),
          muted('Independent designer, currently booking projects for spring.', { 'font-size': '1.125rem' }),
        ],
        { gap: s(4) },
      ),
    ]),
  ),
  part('hero-search', 'hero', 'Search banner', 'Marketplace, travel and directory sites', 'Headline over a large search form with a few quick filters', () =>
    band('section', 'Hero', lg({ background: C.canvas, 'text-align': 'center' }), [
      stack(
        [
          h(1, 'Find a place to stay, anywhere', { 'font-size': 'clamp(2rem, 5vw, 3.25rem)', 'line-height': '1.1' }),
          form([field('Where are you going?', 'search'), field('Check in', 'date'), field('Guests', 'number'), submit('Search')], 'Stays', {
            width: '100%',
            'max-width': '56rem',
            background: C.surface,
            padding: s(3),
            border: line,
            'border-radius': C.radius,
            'box-shadow': '0 8px 30px rgba(0, 0, 0, 0.08)',
          }),
          row([tag('Cabins'), tag('Beachfront'), tag('City'), tag('Countryside'), tag('Pet friendly')], { 'justify-content': 'center', gap: s(2) }),
        ],
        { 'align-items': 'center', gap: s(4) },
      ),
    ]),
  ),
  part('hero-banner', 'hero', 'Sale banner', 'Online store themes', 'A promotion with a product photo and a shop button', () =>
    band('section', 'Hero', lg({ 'padding-block': s(4) }), [
      el(
        'div',
        { lg: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) minmax(0, 1fr)', 'align-items': 'center', gap: s(5), background: C.canvas, border: line, 'border-radius': C.radius, padding: s(5) }, tablet: { 'grid-template-columns': 'minmax(0, 1fr)' }, 'mobile-portrait': { padding: s(4) } },
        [
          stack([eyebrow('Spring collection'), h(1, 'Up to 30% off everything for the garden', { 'font-size': 'clamp(1.75rem, 4vw, 2.75rem)', 'line-height': '1.15' }), muted('Free delivery on orders over $50. Ends Sunday.'), row([button('Shop the sale')])], { gap: s(3) }),
          framed('shop', 1200, 800, 'Plants and garden tools on a table'),
        ],
        { name: 'Banner' },
      ),
    ]),
  ),
];

/* ---------------------------------------------------------------- content */

const contentShell = (children: TreeNode[], styles: StyleMap = {}): Branch =>
  el('main', lg({ display: 'flex', 'flex-direction': 'column', gap: s(4), 'padding-block': s(5), 'min-width': '0', ...styles }), children);

const CONTENT: Part[] = [
  part('content-post-list', 'content', 'Post list', 'Classic blog themes', 'Recent posts with a thumbnail beside each excerpt', () =>
    contentShell([
      h(2, 'Latest posts'),
      ...POSTS.map(([title, cat], i) =>
        el(
          'article',
          { lg: { display: 'grid', 'grid-template-columns': 'minmax(0, 2fr) minmax(0, 3fr)', gap: s(4), 'align-items': 'start', 'padding-bottom': s(4), 'border-bottom': line }, 'mobile-portrait': { 'grid-template-columns': 'minmax(0, 1fr)' } },
          [framed(`post-${i}`, 800, 520, title), stack([eyebrow(cat), h(3, title, { 'font-size': '1.375rem', 'line-height': '1.25' }), meta('12 March · 6 min read'), p('A short excerpt from the post that gives readers a reason to keep going, two or three lines long.'), link('Read more →', { color: C.accent, 'font-weight': '600' })])],
          { name: 'Post' },
        ),
      ),
      row([button('Older posts', false)]),
    ]),
  ),
  part('content-post-grid', 'content', 'Post grid', 'Modern blog and lifestyle themes', 'Posts as cards in a grid: three, two or one across', () =>
    contentShell([
      h(2, 'Latest posts'),
      grid(
        'repeat(3, minmax(0, 1fr))',
        [...POSTS, ['What to plant in early spring', 'Gardening'], ['Notes from a slower year', 'Lifestyle']].map(([title, cat], i) =>
          card([framed(`grid-${i}`, 800, 520, title, { margin: `calc(-1 * ${s(4)}) calc(-1 * ${s(4)}) ${s(2)}`, 'border-radius': '0' }), eyebrow(cat), h(3, title, { 'font-size': '1.125rem', 'line-height': '1.3' }), meta('12 March')], { overflow: 'hidden' }),
        ),
        'repeat(2, minmax(0, 1fr))',
        'Posts',
      ),
    ]),
  ),
  part('content-category-columns', 'content', 'Category blocks', 'News and magazine themes', 'Stories grouped under category headings, two blocks side by side', () => {
    const block = (cat: string, seed: string) =>
      el('section', lg({ display: 'flex', 'flex-direction': 'column', gap: s(3) }), [
        h(3, cat, { 'font-size': '1.25rem', 'padding-bottom': s(2), 'border-bottom': `3px solid ${C.text}` }),
        el('article', lg({ display: 'flex', 'flex-direction': 'column', gap: s(2) }), [framed(seed, 800, 500, `${cat} story`), h(4, `The big ${cat.toLowerCase()} story of the week`, { 'font-size': '1.25rem', 'line-height': '1.3' }), muted('A two-line summary of the story, written to make readers click through.')], { name: 'Lead' }),
        list(['Three more headlines from this section', 'A shorter headline here', 'And one last story worth reading'].map((t) => link(t, { 'font-weight': '600' })), { gap: s(2), 'border-top': line, 'padding-top': s(3) }),
      ], { name: cat });
    return contentShell([h(2, 'More stories'), grid('repeat(2, minmax(0, 1fr))', [block('Business', 'business'), block('Technology', 'tech'), block('Culture', 'culture'), block('Sport', 'sport')], 'repeat(2, minmax(0, 1fr))', 'Categories', { 'row-gap': s(5) })]);
  }),
  part('content-article', 'content', 'Article', 'Long-form publishing sites', 'A readable single column: title, byline, figure, body and a quote', () =>
    contentShell(
      [
        el('article', lg({ display: 'flex', 'flex-direction': 'column', gap: s(3), 'font-size': '1.125rem', 'line-height': '1.7' }), [
          h(2, 'What the river taught me about patience', { 'font-size': 'clamp(1.75rem, 4vw, 2.5rem)', 'line-height': '1.2' }),
          row([el('div', lg({ width: '2.5rem', height: '2.5rem', 'border-radius': '50%', background: C.accent }), [], { name: 'Avatar', attrs: { 'aria-hidden': 'true' } }), stack([txt('strong', 'Alex Rivera'), meta('8 min read · 12 March')], { gap: '0' })], { gap: s(2) }),
          el('figure', lg({ margin: '0', display: 'flex', 'flex-direction': 'column', gap: s(1) }), [framed('river', 1400, 800, 'A river at dawn'), txt('figcaption', 'The river at dawn, a week before the thaw.', lg({ color: C.muted, 'font-size': '0.875rem' }))]),
          p('The first time I sat by the river with a notebook, I wrote nothing. The second time I wrote one line. By the end of the winter I had a hundred pages, and a different idea of what it means to be busy.'),
          h(3, 'Learning to wait', { 'font-size': '1.5rem' }),
          p('Rivers do not hurry, and they still carve canyons. That sentence sounds like a poster, but it changed how I plan my weeks.'),
          el('blockquote', lg({ margin: '0', 'padding-left': s(4), 'border-left': `4px solid ${C.accent}`, 'font-family': C.display, 'font-size': '1.375rem' }), [p('Nothing in nature hurries, yet everything is accomplished.')]),
          p('So I started small. One page a day, then one walk a day, then one evening a week without a screen.'),
        ], { name: 'Article' }),
      ],
      { 'max-width': '42rem', 'margin-inline': 'auto', width: '100%' },
    ),
  ),
  part('content-docs', 'content', 'Docs page', 'Documentation sites', 'Breadcrumbs, a guide with a code sample, a note and next/previous links', () =>
    contentShell([
      el('nav', lg({ 'font-size': '0.875rem', color: C.muted }), [row([link('Docs'), txt('span', '/'), link('Guides'), txt('span', '/'), txt('span', 'Getting started')], { gap: s(2) })], { name: 'Breadcrumbs', attrs: { 'aria-label': 'Breadcrumbs' } }),
      h(2, 'Getting started', { 'font-size': '2.25rem' }),
      muted('Install the package, create your first project and run it locally in five minutes.', { 'font-size': '1.125rem' }),
      h(3, 'Install', { 'font-size': '1.375rem', 'padding-top': s(3) }),
      p('Add the package to your project with your package manager:'),
      el('pre', lg({ margin: '0', padding: s(3), background: '#1f2328', color: '#f6f8fa', 'border-radius': C.radius, overflow: 'auto' }), [txt('code', 'npm install your-package')], { name: 'Code' }),
      el('aside', lg({ padding: s(3), 'border-left': `4px solid ${C.accent}`, background: C.canvas, 'border-radius': C.radius }), [p('Note: you need Node 20 or newer.')], { name: 'Note' }),
      h(3, 'Create a project', { 'font-size': '1.375rem', 'padding-top': s(3) }),
      p('Run the starter command and answer a few questions. It writes a config file and an example page.'),
      row([card([meta('Previous'), link('Introduction', { 'font-weight': '600' })], { flex: '1 1 12rem' }, 'div'), card([meta('Next'), link('Configuration', { 'font-weight': '600' })], { flex: '1 1 12rem', 'text-align': 'right' }, 'div')], { 'padding-top': s(4) }),
    ]),
  ),
  part('content-gallery', 'content', 'Project gallery', 'Portfolio and photography themes', 'A mosaic of project tiles with titles; the first tile is larger', () => {
    const work = ['Harbor Coffee rebrand', 'Field Notes book', 'Atlas app', 'Bloom festival', 'North shop', 'Kinfolk menu'];
    const tile = (title: string, i: number) =>
      el(
        'a',
        i === 0 ? { lg: { 'grid-column': 'span 2', 'grid-row': 'span 2', display: 'flex', 'flex-direction': 'column', gap: s(2), color: 'inherit', 'text-decoration': 'none' }, 'mobile-portrait': { 'grid-column': 'auto', 'grid-row': 'auto' } } : lg({ display: 'flex', 'flex-direction': 'column', gap: s(2), color: 'inherit', 'text-decoration': 'none' }),
        [framed(`work-${i}`, i === 0 ? 1200 : 800, i === 0 ? 900 : 600, title), txt('strong', title), meta(['Branding', 'Print', 'Product', 'Identity', 'Web', 'Print'][i])],
        { name: 'Project', attrs: { href: '#' } },
      );
    return contentShell([h(2, 'Selected work'), grid('repeat(3, minmax(0, 1fr))', work.map(tile), 'repeat(2, minmax(0, 1fr))', 'Gallery', { 'row-gap': s(5) })]);
  }),
  part('content-product-grid', 'content', 'Product grid', 'Online store themes', 'Sorting bar and product cards with price and add-to-cart', () => {
    const products = ['Watering can', 'Linen apron', 'Herb planter', 'Pruning shears', 'Seed set', 'Garden gloves'];
    return contentShell([
      row([h(2, 'Garden'), muted('24 products'), el('select', lg({ 'margin-left': 'auto', padding: s(2), border: line, 'border-radius': C.radius, font: 'inherit', background: C.surface, color: C.text }), ['Sort by popularity', 'Price: low to high', 'Price: high to low'].map((o) => txt('option', o)), { name: 'Sort', attrs: { 'aria-label': 'Sort products' } })], { gap: s(3) }),
      grid(
        'repeat(3, minmax(0, 1fr))',
        products.map((name, i) =>
          card([framed(`product-${i}`, 800, 800, name), h(3, name, { 'font-size': '1.0625rem' }), txt('p', `$${(18 + i * 7).toFixed(2)}`, lg({ margin: '0', 'font-weight': '700' })), button('Add to cart', false, { 'text-align': 'center' })], { padding: s(3) }),
        ),
        'repeat(2, minmax(0, 1fr))',
        'Products',
      ),
    ]);
  }),
  part('content-listing-grid', 'content', 'Listing cards', 'Rental and directory marketplaces', 'Photo-first listing cards with location, rating and price, four across', () => {
    const places = [
      ['Cabin by the lake', 'Lake District', '4.9'],
      ['Loft near the old town', 'Lisbon', '4.8'],
      ['Beach house', 'Algarve', '4.7'],
      ['Farm cottage', 'Tuscany', '4.9'],
      ['Treehouse', 'Oregon', '5.0'],
      ['City studio', 'Copenhagen', '4.6'],
      ['Mountain chalet', 'Alps', '4.8'],
      ['Desert dome', 'Arizona', '4.7'],
    ];
    return contentShell([
      h(2, 'Popular stays'),
      grid(
        'repeat(4, minmax(0, 1fr))',
        places.map(([name, where, rating], i) =>
          el('article', lg({ display: 'flex', 'flex-direction': 'column', gap: s(1) }), [framed(`stay-${i}`, 800, 760, name, { 'margin-bottom': s(1) }), row([h(3, name, { 'font-size': '1rem' }), txt('span', `★ ${rating}`, lg({ 'margin-left': 'auto', 'font-size': '0.875rem' }))], { gap: s(2), 'flex-wrap': 'nowrap' }), meta(where), txt('p', `$${120 + i * 15} night`, lg({ margin: '0', 'font-weight': '600' }))], { name: 'Listing' }),
        ),
        'repeat(2, minmax(0, 1fr))',
        'Listings',
      ),
    ]);
  }),
];

/* --------------------------------------------------------------- sidebars */

const sidebarShell = (children: TreeNode[], styles: StyleMap = {}): Branch =>
  el('aside', lg({ display: 'flex', 'flex-direction': 'column', gap: s(5), 'padding-block': s(5), 'min-width': '0', ...styles }), children);
const widget = (title: string, children: TreeNode[]): Branch =>
  el('section', lg({ display: 'flex', 'flex-direction': 'column', gap: s(2) }), [h(2, title, { 'font-size': '1rem', 'text-transform': 'uppercase', 'letter-spacing': '0.06em', 'padding-bottom': s(2), 'border-bottom': line }), ...children], { name: 'Widget' });

const SIDEBARS: Part[] = [
  part('sidebar-widgets', 'sidebar', 'Blog widgets', 'Classic blog themes', 'Search, about, recent posts, categories and tags', () =>
    sidebarShell([
      form([field('Search the blog', 'search'), submit('Go')], 'Blog'),
      widget('About', [framed('author', 600, 400, 'The author in the garden'), p('Hi, I’m Sam. I write about gardens, slow living and things made by hand.')]),
      widget('Recent posts', [list(POSTS.map(([t]) => link(t)))]),
      widget('Categories', [list(['Gardening (12)', 'Lifestyle (8)', 'Craft (5)', 'Travel (3)'].map((t) => link(t)))]),
      widget('Tags', [row(['seeds', 'spring', 'tools', 'recipes', 'diy'].map(tag), { gap: s(2) })]),
    ]),
  ),
  part('sidebar-nav', 'sidebar', 'Section menu', 'Documentation sites', 'Grouped links with the current page highlighted', () => {
    const group = (title: string, items: string[], current = -1) =>
      el('section', lg({ display: 'flex', 'flex-direction': 'column', gap: s(1) }), [
        h(2, title, { 'font-size': '0.8125rem', 'text-transform': 'uppercase', 'letter-spacing': '0.06em', color: C.muted }),
        list(items.map((t, i) => link(t, i === current ? { color: C.accent, 'font-weight': '700' } : {})), { gap: s(1) }),
      ], { name: title });
    return sidebarShell([el('nav', lg({ display: 'flex', 'flex-direction': 'column', gap: s(4) }), [group('Guides', ['Introduction', 'Getting started', 'Configuration', 'Deploying'], 1), group('Reference', ['API', 'CLI', 'Options']), group('Help', ['FAQ', 'Changelog'])], { name: 'Docs menu', attrs: { 'aria-label': 'Documentation' } })], { gap: s(4), 'font-size': '0.9375rem' });
  }),
  part('sidebar-toc', 'sidebar', 'On this page', 'Documentation and long-read sites', 'A short contents list for the current page', () =>
    sidebarShell([el('nav', lg({ display: 'flex', 'flex-direction': 'column', gap: s(2), 'border-left': line, 'padding-left': s(3) }), [h(2, 'On this page', { 'font-size': '0.8125rem', 'text-transform': 'uppercase', 'letter-spacing': '0.06em', color: C.muted }), list(['Install', 'Create a project', 'Next steps'].map((t) => link(t)), { gap: s(1) })], { name: 'Contents', attrs: { 'aria-label': 'On this page' } })], { 'font-size': '0.9375rem' }),
  ),
  part('sidebar-filters', 'sidebar', 'Shop filters', 'Online store themes', 'Categories, price and checkbox filters for a product list', () => {
    const check = (label: string) => el('label', lg({ display: 'flex', gap: s(2), 'align-items': 'center' }), [el('input', {}, [], { attrs: { type: 'checkbox' } }), text(label)], { name: 'Checkbox' });
    return sidebarShell([
      widget('Categories', [list(['All products', 'Garden (24)', 'Kitchen (18)', 'Home (31)', 'Gifts (9)'].map((t) => link(t)))]),
      widget('Price', [row([field('Min', 'number'), field('Max', 'number')], { gap: s(2), 'flex-wrap': 'nowrap' })]),
      widget('Material', ['Linen', 'Steel', 'Wood', 'Ceramic'].map(check)),
      button('Apply filters', true, { 'text-align': 'center' }),
    ], { gap: s(4) });
  }),
  part('sidebar-profile', 'sidebar', 'Author profile', 'Personal sites and resumes', 'Photo, short bio, contact links and skills', () =>
    sidebarShell([
      card(
        [
          el('div', lg({ width: '6rem', height: '6rem', 'border-radius': '50%', overflow: 'hidden', 'line-height': '0' }), [photo('profile', 300, 300, 'Portrait of Sam Lee')], { name: 'Avatar' }),
          h(2, 'Sam Lee', { 'font-size': '1.375rem' }),
          muted('Designer and writer in Portland. Ten years of making brands and books.'),
          list([link('hello@example.com', { color: C.accent }), link('LinkedIn'), link('Instagram')], { gap: s(1) }),
          row(['Branding', 'Typography', 'Web', 'Print'].map(tag), { gap: s(2) }),
        ],
        { 'align-items': 'flex-start' },
        'section',
      ),
    ]),
  ),
];

/* --------------------------------------------------------------- sections */

const sectionTitle = (title: string, intro?: string, center = true): Branch =>
  stack([h(2, title, { 'font-size': 'clamp(1.75rem, 3.5vw, 2.5rem)', 'line-height': '1.2' }), ...(intro ? [muted(intro, { 'font-size': '1.125rem', 'max-width': '40rem' })] : [])], {
    gap: s(2),
    'margin-bottom': s(5),
    ...(center ? { 'align-items': 'center', 'text-align': 'center' } : {}),
  });

const SECTIONS: Part[] = [
  part('section-features', 'section', 'Feature cards', 'Business and SaaS landing pages', 'Title and three feature cards with icons', () =>
    band('section', 'Features', {}, [
      sectionTitle('Everything you need to get going', 'The tools a small team needs, without the ones it doesn’t.'),
      grid(
        'repeat(3, minmax(0, 1fr))',
        [
          ['Plan together', 'Shared boards and timelines that everyone can read at a glance.'],
          ['Ship faster', 'Automations take care of the busywork between idea and launch.'],
          ['Stay in the loop', 'Updates arrive where you already work, not in another inbox.'],
        ].map(([title, body]) => card([icon(), h(3, title, { 'font-size': '1.25rem' }), muted(body)])),
      ),
    ]),
  ),
  part('section-logos', 'section', 'Logo strip', 'SaaS and agency sites', 'A line of customer names under a short heading', () =>
    band('section', 'Logos', lg({ 'padding-block': s(4), 'border-block': line }), [
      h(2, 'Trusted by teams at', { 'font-size': '0.875rem', 'text-transform': 'uppercase', 'letter-spacing': '0.08em', color: C.muted, 'text-align': 'center', 'margin-bottom': s(3) }),
      row(['Northwind', 'Acme Co', 'Globex', 'Initech', 'Umbrella', 'Hooli'].map((n) => txt('span', n, lg({ 'font-family': C.display, 'font-size': '1.375rem', 'font-weight': '700', color: C.muted }))), { 'justify-content': 'space-around', gap: s(5) }, { 'mobile-portrait': { gap: s(3), 'justify-content': 'center' } }),
    ]),
  ),
  part('section-testimonials', 'section', 'Testimonials', 'Business and course themes', 'Three customer quotes with names', () =>
    band('section', 'Testimonials', lg({ background: C.canvas }), [
      sectionTitle('What our customers say'),
      grid(
        'repeat(3, minmax(0, 1fr))',
        [
          ['“We moved our whole team over in a day and never looked back.”', 'Priya N.', 'Operations lead'],
          ['“The support team answered before I finished my coffee.”', 'Marcus T.', 'Founder'],
          ['“It replaced three tools and two spreadsheets.”', 'Jo K.', 'Project manager'],
        ].map(([quote, name, role]) =>
          el('figure', lg({ margin: '0', display: 'flex', 'flex-direction': 'column', gap: s(3), background: C.surface, border: line, 'border-radius': C.radius, padding: s(4) }), [
            el('blockquote', lg({ margin: '0', 'font-size': '1.125rem' }), [p(quote)]),
            el('figcaption', {}, [txt('strong', name), muted(role, { 'font-size': '0.875rem' })]),
          ], { name: 'Testimonial' }),
        ),
      ),
    ]),
  ),
  part('section-pricing', 'section', 'Pricing table', 'SaaS and membership sites', 'Three plans with the middle one highlighted', () => {
    const plan = (name: string, price: string, items: string[], featured = false) =>
      card(
        [h(3, name, { 'font-size': '1.25rem' }), row([txt('span', price, lg({ 'font-size': '2.5rem', 'font-weight': '700' })), muted('/ month')], { gap: s(1), 'align-items': 'baseline' }), list(items.map((i) => text(`✓ ${i}`))), button(featured ? 'Start free trial' : 'Choose plan', featured, { 'text-align': 'center', 'margin-top': 'auto' })],
        featured ? { border: `2px solid ${C.accent}`, 'box-shadow': '0 12px 40px rgba(0, 0, 0, 0.1)', gap: s(3) } : { gap: s(3) },
      );
    return band('section', 'Pricing', {}, [
      sectionTitle('Simple, fair pricing', 'Start free. Upgrade when your team grows.'),
      grid('repeat(3, minmax(0, 1fr))', [plan('Starter', '$0', ['Up to 3 people', '5 projects', 'Community support']), plan('Team', '$12', ['Unlimited people', 'Unlimited projects', 'Automations', 'Email support'], true), plan('Business', '$29', ['Everything in Team', 'Single sign-on', 'Audit log', 'Priority support'])], 'minmax(0, 1fr)', 'Plans', { 'align-items': 'stretch' }),
    ]);
  }),
  part('section-cta', 'section', 'Call to action', 'Business and SaaS landing pages', 'A colored band with a headline and a button', () =>
    band('section', 'Call to action', lg({ background: C.accent, color: C.onAccent, 'text-align': 'center' }), [
      stack([h(2, 'Ready to get started?', { 'font-size': 'clamp(1.75rem, 3.5vw, 2.5rem)', color: C.onAccent }), p('Try it free for 14 days. No credit card needed.', { 'font-size': '1.125rem', color: C.onAccent }), row([button('Start your free trial', false, { color: '#1f2328', background: '#ffffff', border: '1px solid #ffffff' })], { 'justify-content': 'center' })], { 'align-items': 'center', gap: s(3) }),
    ]),
  ),
  part('section-faq', 'section', 'FAQ', 'SaaS, course and service sites', 'Questions that open to show their answers', () =>
    band('section', 'FAQ', {}, [
      sectionTitle('Questions and answers'),
      el(
        'div',
        lg({ display: 'flex', 'flex-direction': 'column', gap: s(2), 'max-width': '48rem', 'margin-inline': 'auto' }),
        [
          ['Is there a free plan?', 'Yes. The Starter plan is free forever for up to three people.'],
          ['Can I cancel at any time?', 'Yes. Plans are monthly and you can cancel from your account page.'],
          ['Do you offer discounts?', 'Nonprofits and schools get 50% off any plan. Contact us to apply.'],
        ].map(([q, a]) => el('details', lg({ border: line, 'border-radius': C.radius, padding: s(3), background: C.surface }), [txt('summary', q, lg({ 'font-weight': '600', cursor: 'pointer' })), p(a, { 'padding-top': s(2), color: C.muted })], { name: 'Question' })),
        { name: 'Questions' },
      ),
    ]),
  ),
  part('section-newsletter', 'section', 'Newsletter', 'Blog and publishing themes', 'A short pitch beside an email sign-up form', () =>
    band('section', 'Newsletter', lg({ background: C.canvas }), [
      grid('minmax(0, 1fr) minmax(0, 1fr)', [stack([h(2, 'Get the weekly letter', { 'font-size': '1.75rem' }), muted('One email every Sunday with new posts and a few good links. No spam, ever.')]), signup()], 'minmax(0, 1fr)', 'Newsletter', { 'align-items': 'center' }),
    ]),
  ),
  part('section-stats', 'section', 'Numbers', 'Agency and nonprofit sites', 'Four large figures with labels', () =>
    band('section', 'Numbers', {}, [
      h(2, 'Our year in numbers', { 'font-size': '1.75rem', 'text-align': 'center', 'margin-bottom': s(4) }),
      grid('repeat(4, minmax(0, 1fr))', [['120+', 'Projects shipped'], ['98%', 'Happy clients'], ['14', 'Countries'], ['9', 'Awards']].map(([n, l]) => stack([txt('p', n, lg({ margin: '0', 'font-size': '3rem', 'font-weight': '700', color: C.accent, 'font-family': C.display })), muted(l)], { 'align-items': 'center', 'text-align': 'center', gap: s(1) })), 'repeat(2, minmax(0, 1fr))', 'Numbers'),
    ]),
  ),
  part('section-categories', 'section', 'Category chips', 'Marketplace and directory sites', 'A row of category links to browse by', () =>
    band('section', 'Categories', lg({ 'padding-block': s(4) }), [h(2, 'Browse by type', { 'font-size': '1.25rem', 'margin-bottom': s(3) }), row(['Cabins', 'Beachfront', 'Castles', 'Tiny homes', 'Lakefront', 'Farms', 'Treehouses', 'Skiing', 'Camping', 'Design'].map(tag), { gap: s(2) })]),
  ),
  part('section-menu', 'section', 'Menu', 'Restaurant and café themes', 'Two columns of dishes with prices', () => {
    const dish = (name: string, desc: string, price: string) =>
      el('div', lg({ display: 'flex', 'flex-direction': 'column', gap: s(1), 'padding-bottom': s(3), 'border-bottom': `1px dashed ${C.border}` }), [row([txt('strong', name), txt('span', price, lg({ 'margin-left': 'auto', 'font-weight': '700' }))], { gap: s(2), 'flex-wrap': 'nowrap' }), muted(desc)], { name: 'Dish' });
    const course = (title: string, dishes: [string, string, string][]) => stack([h(3, title, { 'font-size': '1.375rem', 'font-family': C.display }), ...dishes.map(([n, d, pr]) => dish(n, d, pr))], { gap: s(3) });
    return band('section', 'Menu', {}, [
      sectionTitle('Our menu', 'Changes with the seasons. Ask us about allergies.'),
      grid('repeat(2, minmax(0, 1fr))', [
        course('Starters', [['Spring soup', 'Peas, mint and crème fraîche', '$9'], ['Burrata', 'Tomatoes, basil, grilled bread', '$14'], ['Crispy squid', 'Lemon and aioli', '$12']]),
        course('Mains', [['Roast chicken', 'Garden greens and jus', '$24'], ['Wild mushroom risotto', 'Parmesan and thyme', '$21'], ['Catch of the day', 'Market vegetables', '$28']]),
      ], 'minmax(0, 1fr)', 'Courses', { gap: s(5) }),
    ], '960px');
  }),
  part('section-location', 'section', 'Hours and location', 'Restaurant and local business themes', 'Opening hours, address and a map placeholder', () =>
    band('section', 'Visit us', lg({ background: C.canvas }), [
      grid(
        'minmax(0, 1fr) minmax(0, 1fr)',
        [
          stack([
            h(2, 'Visit us', { 'font-size': '2rem' }),
            p('12 Market Street, Riverside'),
            el('dl', lg({ display: 'grid', 'grid-template-columns': 'auto minmax(0, 1fr)', gap: `${s(1)} ${s(4)}`, margin: '0' }), [txt('dt', 'Tue–Thu', lg({ 'font-weight': '600' })), txt('dd', '12:00–22:00', lg({ margin: '0' })), txt('dt', 'Fri–Sat', lg({ 'font-weight': '600' })), txt('dd', '12:00–23:00', lg({ margin: '0' })), txt('dt', 'Sunday', lg({ 'font-weight': '600' })), txt('dd', '12:00–17:00', lg({ margin: '0' }))], { name: 'Hours' }),
            row([button('Get directions'), button('Call us', false)]),
          ], { gap: s(3) }),
          framed('map', 1000, 700, 'Map of the street around the restaurant'),
        ],
        'minmax(0, 1fr)',
        'Location',
        { 'align-items': 'center', gap: s(5) },
      ),
    ]),
  ),
];

/* ---------------------------------------------------------------- footers */

const footerShell = (children: TreeNode[], styles: StyleMap = {}): Branch => el('footer', lg({ 'border-top': line, background: C.surface, 'padding-block': s(5), ...styles }), [wrap(children)]);
const smallPrint = (): Branch => muted('© 2026 Site title. All rights reserved.', { 'font-size': '0.875rem' });
const linkColumn = (title: string, items: string[]): Branch =>
  el('section', lg({ display: 'flex', 'flex-direction': 'column', gap: s(2) }), [h(2, title, { 'font-size': '0.875rem', 'text-transform': 'uppercase', 'letter-spacing': '0.06em' }), list(items.map((i) => link(i, { color: C.muted })))], { name: title });

const FOOTERS: Part[] = [
  part('footer-simple', 'footer', 'Simple', 'Almost every theme', 'Small print on the left, a few links on the right', () =>
    footerShell([row([smallPrint(), menu(['Privacy', 'Terms', 'Contact'], { 'margin-left': 'auto', gap: s(3), 'font-size': '0.875rem' }, { 'mobile-portrait': { 'margin-left': '0' } })], { 'justify-content': 'space-between' })], { 'padding-block': s(4) }),
  ),
  part('footer-columns', 'footer', 'Link columns', 'Business, shop and magazine themes', 'About text and three columns of links over the small print', () =>
    footerShell([
      grid(
        'minmax(0, 2fr) repeat(3, minmax(0, 1fr))',
        [stack([brand(), muted('A short description of the site, the company behind it or what readers will find here.')], { gap: s(2) }), linkColumn('Company', ['About', 'Careers', 'Press']), linkColumn('Resources', ['Blog', 'Guides', 'Help center']), linkColumn('Legal', ['Privacy', 'Terms', 'Cookies'])],
        'repeat(2, minmax(0, 1fr))',
        'Columns',
      ),
      el('div', lg({ 'margin-top': s(5), 'padding-top': s(3), 'border-top': line }), [smallPrint()], { name: 'Bottom bar' }),
    ]),
  ),
  part('footer-centered', 'footer', 'Centered', 'Portfolio, restaurant and personal sites', 'Centered name, social links and small print', () =>
    footerShell([stack([brand('Site title', { 'font-size': '1.25rem' }), menu(['Instagram', 'Dribbble', 'LinkedIn', 'Email'], { 'justify-content': 'center', gap: s(3) }), smallPrint()], { 'align-items': 'center', 'text-align': 'center', gap: s(3) })]),
  ),
  part('footer-newsletter', 'footer', 'With sign-up', 'SaaS and publishing sites', 'Newsletter sign-up beside link columns, over the small print', () =>
    footerShell([
      grid(
        'minmax(0, 2fr) repeat(2, minmax(0, 1fr))',
        [stack([h(2, 'Stay in the loop', { 'font-size': '1.25rem' }), muted('Product news and tips, once a month.'), signup()], { gap: s(2) }), linkColumn('Product', ['Features', 'Pricing', 'Changelog']), linkColumn('Company', ['About', 'Blog', 'Contact'])],
        'minmax(0, 1fr)',
        'Columns',
      ),
      el('div', lg({ 'margin-top': s(5), 'padding-top': s(3), 'border-top': line }), [smallPrint()], { name: 'Bottom bar' }),
    ]),
  ),
];

export const PARTS: readonly Part[] = [...HEADERS, ...HEROES, ...CONTENT, ...SIDEBARS, ...SECTIONS, ...FOOTERS];

export function getPart(id: string): Part | undefined {
  return PARTS.find((x) => x.id === id);
}

export const partsForSlot = (slot: PartSlot): Part[] => PARTS.filter((x) => x.slot === slot);
export const getPartSlot = (slot: string): PartSlotInfo | undefined => PART_SLOTS.find((x) => x.id === slot);

/** The part a branch was made from (by its `part:<id>` type), if any. */
export function partOf(node: TreeNode | null | undefined): Part | undefined {
  return node && isBranch(node) && node.type?.startsWith(PART_TYPE_PREFIX) ? getPart(node.type.slice(PART_TYPE_PREFIX.length)) : undefined;
}

/** The page layout a branch is the grid of (by its `layout:<id>` type), if any. */
export function layoutOf(node: TreeNode | null | undefined): PageLayout | undefined {
  return node && isBranch(node) && node.type?.startsWith(LAYOUT_TYPE_PREFIX) ? getPageLayout(node.type.slice(LAYOUT_TYPE_PREFIX.length)) : undefined;
}

/** The branches from `root` down to node `id` (the node itself last when it is a branch). */
function chainTo(root: Branch, id: string): Branch[] | null {
  if (root.id === id) return [root];
  for (const c of root.children) {
    if (c.id === id) return isBranch(c) ? [root, c] : [root];
    if (isBranch(c)) {
      const below = chainTo(c, id);
      if (below) return [root, ...below];
    }
  }
  return null;
}

/** The nearest branch at or above node `id` that `match` accepts. */
function nearest<T>(root: Branch, id: string, match: (b: Branch) => T | undefined): { branch: Branch; value: T } | null {
  const chain = chainTo(root, id) ?? [];
  for (let i = chain.length - 1; i >= 0; i--) {
    const value = match(chain[i]);
    if (value) return { branch: chain[i], value };
  }
  return null;
}

/** The part that holds node `id` (the node itself or its nearest part ancestor). */
export function findPart(root: Branch, id: string): { branch: Branch; part: Part } | null {
  const hit = nearest(root, id, (b) => partOf(b));
  return hit && { branch: hit.branch, part: hit.value };
}

/**
 * The part to swap for node `id`: the part that holds it, or, for a page layout's area wrapper,
 * the part inside it.
 */
export function partAt(root: Branch, id: string): { branch: Branch; part: Part } | null {
  const hit = findPart(root, id);
  if (hit) return hit;
  const node = findNode(root, id);
  if (node && isBranch(node) && node.type === 'layout-area' && node.children.length === 1) {
    const part = partOf(node.children[0]);
    if (part) return { branch: node.children[0] as Branch, part };
  }
  return null;
}

/** The page layout grid that holds node `id`, or else the first one in the tree. */
export function findPageLayout(root: Branch, id?: string): { branch: Branch; layout: PageLayout } | null {
  if (id) {
    const hit = nearest(root, id, (b) => layoutOf(b));
    if (hit) return { branch: hit.branch, layout: hit.value };
  }
  let first: { branch: Branch; layout: PageLayout } | null = null;
  const visit = (b: Branch) => {
    const layout = layoutOf(b);
    if (layout) first = { branch: b, layout };
    else for (const c of b.children) if (!first && isBranch(c)) visit(c);
  };
  visit(root);
  return first;
}

/* ------------------------------------------------------------- swapping */

/** Style properties that place a branch in its parent; a swapped-in part keeps them. */
const PLACEMENT = ['grid-area', 'grid-column', 'grid-row', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end', 'order', 'align-self', 'justify-self', 'place-self'];

const headingLevel = (b: Branch): number | null => (/^h[1-6]$/.test(b.tag) ? Number(b.tag[1]) : null);

/** The level of the first heading in a branch, if it has any. */
export function topHeading(node: TreeNode): number | null {
  if (!isBranch(node)) return null;
  const own = headingLevel(node);
  if (own) return own;
  for (const c of node.children) {
    const level = topHeading(c);
    if (level) return level;
  }
  return null;
}

/** Move every heading in a branch up or down by `delta` levels (kept between 1 and 6). */
export function shiftHeadings<T extends TreeNode>(node: T, delta: number): T {
  if (!delta || !isBranch(node)) return node;
  const level = headingLevel(node);
  const tag = level ? `h${Math.min(6, Math.max(1, level + delta))}` : node.tag;
  return { ...node, tag, children: node.children.map((c) => shiftHeadings(c, delta)) };
}

/** Make a branch's first heading `level`, moving the rest along with it. */
const withTopHeading = <T extends TreeNode>(node: T, level: number | null | undefined): T => {
  const top = topHeading(node);
  return level && top ? shiftHeadings(node, level - top) : node;
};

/** Copy the placement styles (grid area, order …) of `from` onto `to`, per display. */
function keepPlacement(from: Branch, to: Branch): Branch {
  const styles: DisplayStyles = { ...to.styles };
  for (const [display, map] of Object.entries(to.styles) as [DisplayId, StyleMap][]) {
    const rest = Object.fromEntries(Object.entries(map).filter(([k]) => !PLACEMENT.includes(k)));
    if (Object.keys(rest).length) styles[display] = rest;
    else delete styles[display];
  }
  for (const [display, map] of Object.entries(from.styles) as [DisplayId, StyleMap][]) {
    const placed = Object.fromEntries(Object.entries(map ?? {}).filter(([k]) => PLACEMENT.includes(k)));
    if (Object.keys(placed).length) styles[display] = { ...styles[display], ...placed };
  }
  return { ...to, styles };
}

/**
 * Replace the part `id` (a branch made from a part, or an instance of a component saved from one)
 * with a fresh copy of part `partId`. The new part keeps the old one's place in a grid (grid area,
 * order …) and its heading level (an `<h1>` hero stays an `<h1>`). Branches that aren't parts, and
 * branches inside a component instance (which follow their component), are refused.
 */
export function swapPart(root: Branch, id: string, partId: string): { root: Branch; branch: Branch } {
  const target = findNode(root, id);
  const part = getPart(partId);
  if (!target || !isBranch(target)) throw new Error(`No branch "${id}" in the tree`);
  if (!part) throw new Error(`No part "${partId}". Parts: ${PARTS.map((x) => x.id).join(', ')}`);
  if (target.id === root.id) throw new Error('The tree root cannot be swapped for a part');
  if (instanceRoleIn(root, id) === 'inside') throw new Error('This branch is inside a component instance, which follows its component: swap the instance itself, or edit the component');
  if (!partOf(target)) throw new Error(`${target.name ? `"${target.name}"` : `<${target.tag}>`} is not a part (a header, hero, content, sidebar, section or footer from a page layout), so there is nothing to swap`);
  const branch = keepPlacement(target, withTopHeading(part.create(), topHeading(target)));
  return { root: updateNode(root, id, () => branch), branch };
}

/* ---------------------------------------------------------- page layouts */

/**
 * A gutter column, growing to center the content. The column gap beside it is the page's side
 * margin, so the gap is the page padding on smaller displays.
 */
const GUTTER = 'minmax(0, 1fr)';
const areas = (rows: string[][]): string => rows.map((r) => `"${r.join(' ')}"`).join(' ');
/** Full-width rows span every column; others are written out. */
const rows = (cols: number, spec: (string | string[])[]): string => areas(spec.map((r) => (Array.isArray(r) ? r : Array.from({ length: cols }, () => r))));

interface LayoutSpec {
  id: string;
  label: string;
  description: string;
  inspiration: string;
  areas: LayoutArea[];
  grid: DisplayStyles;
}

function layoutGrid(byDisplay: Partial<Record<DisplayId, { columns: string[]; rows: (string | string[])[] }>>): DisplayStyles {
  const styles: DisplayStyles = {};
  for (const [display, spec] of Object.entries(byDisplay) as [DisplayId, { columns: string[]; rows: (string | string[])[] }][]) {
    styles[display] = { 'grid-template-columns': spec.columns.join(' '), 'grid-template-areas': rows(spec.columns.length, spec.rows) };
  }
  styles.lg = { display: 'grid', 'column-gap': s(5), 'row-gap': '0', 'align-items': 'start', ...styles.lg };
  styles.tablet = { ...styles.tablet, 'column-gap': s(3) };
  return styles;
}

/** Marks a wrapper that places a component instance (or text) in a page layout's grid area. */
export const AREA_TYPE = 'layout-area';

/** A grid child's own content: the branch, or what an area wrapper holds. */
const inner = (child: TreeNode): TreeNode => (isBranch(child) && child.type === AREA_TYPE && child.children.length === 1 ? child.children[0] : child);
const areaName = (child: TreeNode): string | undefined => (isBranch(child) ? child.styles.lg?.['grid-area'] : undefined);

/** The children of a page layout grid, with the part each holds and the area it is in. */
export function pageAreas(grid: Branch): { node: TreeNode; content: TreeNode; part: Part | undefined; area: string | undefined }[] {
  return grid.children.map((node) => ({ node, content: inner(node), part: partOf(inner(node)), area: areaName(node) }));
}

/**
 * Put a grid child into an area. A component instance takes its styles from its component, so it
 * (like a text leaf) goes in a wrapper that holds the area instead.
 */
function intoArea(area: string, node: TreeNode): Branch {
  if (isBranch(node) && node.type === AREA_TYPE) return { ...node, name: `${area} area`, styles: { lg: { ...node.styles.lg, 'grid-area': area } } };
  if (!isBranch(node) || node.instance) return el('div', lg({ 'grid-area': area, 'min-width': '0' }), [node], { type: AREA_TYPE, name: `${area} area` });
  return placeArea({ area, slot: 'section', part: '' }, node);
}

/** Areas outside the main/aside rows stretch: full-width bands fill their row. */
function placeArea(area: LayoutArea, branch: Branch): Branch {
  if (branch.instance) return intoArea(area.area, branch);
  const styles: DisplayStyles = { ...branch.styles };
  for (const display of Object.keys(styles) as DisplayId[]) {
    const rest = Object.fromEntries(Object.entries(styles[display] ?? {}).filter(([k]) => !PLACEMENT.includes(k)));
    if (Object.keys(rest).length) styles[display] = rest;
    else delete styles[display];
  }
  styles.lg = { ...styles.lg, 'grid-area': area.area };
  return { ...branch, styles };
}

function makeLayout(spec: LayoutSpec): PageLayout {
  const layout: PageLayout = {
    ...spec,
    create: (name = spec.label, chosen = {}) => {
      const tree = createTree(name);
      tree.root.styles = { lg: { margin: '0' } };
      const children = spec.areas.map((a) => {
        const picked = chosen[a.area] ? getPart(chosen[a.area]) : undefined;
        if (chosen[a.area] && (!picked || picked.slot !== a.slot)) throw new Error(`Part "${chosen[a.area]}" doesn't fit the ${a.area} area (a ${a.slot}): use one of ${partsForSlot(a.slot).map((x) => x.id).join(', ')}`);
        return placeArea(a, withTopHeading((picked ?? getPart(a.part)!).create(), a.headingTop));
      });
      tree.root.children = [el('div', cloneStyles(spec.grid), children, { type: LAYOUT_TYPE_PREFIX + spec.id, name: `${spec.label} layout` })];
      return tree;
    },
  };
  return layout;
}

const cloneStyles = (styles: DisplayStyles): DisplayStyles => JSON.parse(JSON.stringify(styles)) as DisplayStyles;
const content = (max: string) => `minmax(0, ${max})`;

export const PAGE_LAYOUTS: readonly PageLayout[] = [
  makeLayout({
    id: 'blog-sidebar',
    label: 'Blog with sidebar',
    inspiration: 'The classic layout of lightweight multipurpose WordPress themes',
    description: 'Header, a post list with a widget sidebar on the right, and link columns in the footer; the sidebar drops below on tablets',
    areas: [
      { area: 'header', slot: 'header', part: 'header-classic' },
      { area: 'main', slot: 'content', part: 'content-post-list', headingTop: 1 },
      { area: 'aside', slot: 'sidebar', part: 'sidebar-widgets' },
      { area: 'footer', slot: 'footer', part: 'footer-columns' },
    ],
    grid: layoutGrid({
      lg: { columns: [GUTTER, content('820px'), content('300px'), GUTTER], rows: ['header', ['.', 'main', 'aside', '.'], 'footer'] },
      tablet: { columns: [GUTTER, content('820px'), GUTTER], rows: ['header', ['.', 'main', '.'], ['.', 'aside', '.'], 'footer'] },
    }),
  }),
  makeLayout({
    id: 'magazine',
    label: 'Magazine',
    inspiration: 'News and magazine themes',
    description: 'Masthead, a featured-stories grid, category blocks beside a sidebar, and a footer with link columns',
    areas: [
      { area: 'header', slot: 'header', part: 'header-masthead' },
      { area: 'hero', slot: 'hero', part: 'hero-featured-posts' },
      { area: 'main', slot: 'content', part: 'content-category-columns' },
      { area: 'aside', slot: 'sidebar', part: 'sidebar-widgets' },
      { area: 'newsletter', slot: 'section', part: 'section-newsletter' },
      { area: 'footer', slot: 'footer', part: 'footer-columns' },
    ],
    grid: layoutGrid({
      lg: { columns: [GUTTER, content('860px'), content('300px'), GUTTER], rows: ['header', 'hero', ['.', 'main', 'aside', '.'], 'newsletter', 'footer'] },
      tablet: { columns: [GUTTER, content('860px'), GUTTER], rows: ['header', 'hero', ['.', 'main', '.'], ['.', 'aside', '.'], 'newsletter', 'footer'] },
    }),
  }),
  makeLayout({
    id: 'business',
    label: 'Business',
    inspiration: 'Business starter sites of popular multipurpose themes',
    description: 'Split hero, feature cards, testimonials and a call to action, all full-width bands',
    areas: [
      { area: 'header', slot: 'header', part: 'header-classic' },
      { area: 'hero', slot: 'hero', part: 'hero-split' },
      { area: 'features', slot: 'section', part: 'section-features' },
      { area: 'numbers', slot: 'section', part: 'section-stats' },
      { area: 'testimonials', slot: 'section', part: 'section-testimonials' },
      { area: 'cta', slot: 'section', part: 'section-cta' },
      { area: 'footer', slot: 'footer', part: 'footer-columns' },
    ],
    grid: layoutGrid({ lg: { columns: ['minmax(0, 1fr)'], rows: ['header', 'hero', 'features', 'numbers', 'testimonials', 'cta', 'footer'] } }),
  }),
  makeLayout({
    id: 'saas',
    label: 'SaaS product',
    inspiration: 'Product sites of software startups',
    description: 'Header with a button, centered hero with a screenshot, logo strip, features, pricing, FAQ and a sign-up footer',
    areas: [
      { area: 'header', slot: 'header', part: 'header-cta' },
      { area: 'hero', slot: 'hero', part: 'hero-centered' },
      { area: 'logos', slot: 'section', part: 'section-logos' },
      { area: 'features', slot: 'section', part: 'section-features' },
      { area: 'pricing', slot: 'section', part: 'section-pricing' },
      { area: 'faq', slot: 'section', part: 'section-faq' },
      { area: 'footer', slot: 'footer', part: 'footer-newsletter' },
    ],
    grid: layoutGrid({ lg: { columns: ['minmax(0, 1fr)'], rows: ['header', 'hero', 'logos', 'features', 'pricing', 'faq', 'footer'] } }),
  }),
  makeLayout({
    id: 'portfolio',
    label: 'Portfolio',
    inspiration: 'Designer portfolios and creative studio themes',
    description: 'Minimal header, a big statement, a project mosaic and a centered footer',
    areas: [
      { area: 'header', slot: 'header', part: 'header-minimal' },
      { area: 'hero', slot: 'hero', part: 'hero-intro' },
      { area: 'main', slot: 'content', part: 'content-gallery' },
      { area: 'footer', slot: 'footer', part: 'footer-centered' },
    ],
    grid: layoutGrid({ lg: { columns: [GUTTER, content('1200px'), GUTTER], rows: ['header', 'hero', ['.', 'main', '.'], 'footer'] } }),
  }),
  makeLayout({
    id: 'docs',
    label: 'Documentation',
    inspiration: 'Documentation and knowledge-base sites',
    description: 'Search header, section menu on the left, the guide in the middle and “On this page” on the right; one column on tablets',
    areas: [
      { area: 'header', slot: 'header', part: 'header-search' },
      { area: 'main', slot: 'content', part: 'content-docs', headingTop: 1 },
      { area: 'nav', slot: 'sidebar', part: 'sidebar-nav' },
      { area: 'toc', slot: 'sidebar', part: 'sidebar-toc' },
      { area: 'footer', slot: 'footer', part: 'footer-simple' },
    ],
    grid: layoutGrid({
      lg: { columns: [GUTTER, content('220px'), content('760px'), content('200px'), GUTTER], rows: ['header', ['.', 'nav', 'main', 'toc', '.'], 'footer'] },
      tablet: { columns: [GUTTER, content('760px'), GUTTER], rows: ['header', ['.', 'nav', '.'], ['.', 'main', '.'], ['.', 'toc', '.'], 'footer'] },
    }),
  }),
  makeLayout({
    id: 'shop',
    label: 'Online shop',
    inspiration: 'The default storefront themes of WordPress shops',
    description: 'Header with search and cart, a sale banner, filters on the left of a product grid, and link columns',
    areas: [
      { area: 'header', slot: 'header', part: 'header-search' },
      { area: 'hero', slot: 'hero', part: 'hero-banner' },
      { area: 'main', slot: 'content', part: 'content-product-grid' },
      { area: 'aside', slot: 'sidebar', part: 'sidebar-filters' },
      { area: 'footer', slot: 'footer', part: 'footer-columns' },
    ],
    grid: layoutGrid({
      lg: { columns: [GUTTER, content('260px'), content('920px'), GUTTER], rows: ['header', 'hero', ['.', 'aside', 'main', '.'], 'footer'] },
      tablet: { columns: [GUTTER, content('920px'), GUTTER], rows: ['header', 'hero', ['.', 'main', '.'], ['.', 'aside', '.'], 'footer'] },
    }),
  }),
  makeLayout({
    id: 'listings',
    label: 'Listings',
    inspiration: 'Rental, travel and directory marketplaces',
    description: 'Search header and banner, category chips, a four-across listing grid and a simple footer',
    areas: [
      { area: 'header', slot: 'header', part: 'header-minimal' },
      { area: 'hero', slot: 'hero', part: 'hero-search' },
      { area: 'categories', slot: 'section', part: 'section-categories' },
      { area: 'main', slot: 'content', part: 'content-listing-grid' },
      { area: 'footer', slot: 'footer', part: 'footer-simple' },
    ],
    grid: layoutGrid({ lg: { columns: [GUTTER, content('1200px'), GUTTER], rows: ['header', 'hero', 'categories', ['.', 'main', '.'], 'footer'] } }),
  }),
  makeLayout({
    id: 'story',
    label: 'Long-form story',
    inspiration: 'Long-form reading and newsletter platforms',
    description: 'A quiet header, one narrow reading column, a newsletter sign-up and a simple footer',
    areas: [
      { area: 'header', slot: 'header', part: 'header-minimal' },
      { area: 'main', slot: 'content', part: 'content-article', headingTop: 1 },
      { area: 'newsletter', slot: 'section', part: 'section-newsletter' },
      { area: 'footer', slot: 'footer', part: 'footer-simple' },
    ],
    grid: layoutGrid({ lg: { columns: [GUTTER, content('720px'), GUTTER], rows: ['header', ['.', 'main', '.'], 'newsletter', 'footer'] } }),
  }),
  makeLayout({
    id: 'local',
    label: 'Restaurant',
    inspiration: 'Restaurant, café and local business themes',
    description: 'Centered header, a cover photo, the menu, reviews, opening hours with a map, and a centered footer',
    areas: [
      { area: 'header', slot: 'header', part: 'header-centered' },
      { area: 'hero', slot: 'hero', part: 'hero-cover' },
      { area: 'menu', slot: 'section', part: 'section-menu' },
      { area: 'reviews', slot: 'section', part: 'section-testimonials' },
      { area: 'visit', slot: 'section', part: 'section-location' },
      { area: 'footer', slot: 'footer', part: 'footer-centered' },
    ],
    grid: layoutGrid({ lg: { columns: ['minmax(0, 1fr)'], rows: ['header', 'hero', 'menu', 'reviews', 'visit', 'footer'] } }),
  }),
];

export function getPageLayout(id: string): PageLayout | undefined {
  return PAGE_LAYOUTS.find((l) => l.id === id);
}

/** Headings can't move inside a component instance: it follows its component. */
const shiftable = (node: TreeNode): boolean => !(isBranch(node) && node.instance);

/** Demote extra `<h1>`s among a grid's children so the page keeps one (instances can't move, so they keep theirs first). */
function oneH1(children: TreeNode[]): TreeNode[] {
  const holders = children.map((c, i) => ({ i, content: inner(c), top: topHeading(inner(c)) })).filter((x) => x.top === 1);
  if (holders.length < 2) return children;
  const keep = holders.find((x) => !shiftable(x.content)) ?? holders[0];
  return children.map((c, i) => {
    const h = holders.find((x) => x.i === i);
    if (!h || h === keep || !shiftable(h.content)) return c;
    const shifted = shiftHeadings(h.content, 1);
    return c === h.content ? shifted : { ...(c as Branch), children: [shifted] };
  });
}

/** Parse `grid-template-areas` into rows of cell names. */
const parseAreas = (value: string | undefined): string[][] => (value?.match(/"[^"]*"/g) ?? []).map((r) => r.slice(1, -1).trim().split(/\s+/));

/**
 * Give a grid child an area of its own: a new row in `grid-template-areas` on every display,
 * placed before the row of the next child that has an area. Bands (headers, heroes, sections,
 * footers) span the whole row; content and sidebars take the columns of the page's content row.
 */
function addAreaRow(grid: Branch, childIndex: number, area: string, slot: PartSlot): Branch {
  const wide = slot !== 'content' && slot !== 'sidebar';
  const contentAreas = new Set(pageAreas(grid).filter((a) => a.part && (a.part.slot === 'content' || a.part.slot === 'sidebar') && a.area).map((a) => a.area!));
  const nextArea = grid.children.slice(childIndex + 1).map(areaName).find(Boolean);
  const styles: DisplayStyles = { ...grid.styles };
  for (const [display, map] of Object.entries(grid.styles) as [DisplayId, StyleMap][]) {
    const rowsNow = parseAreas(map?.['grid-template-areas']);
    if (!rowsNow.length) continue;
    const cols = rowsNow[0].length;
    const model = wide ? null : rowsNow.find((r) => r.some((c) => contentAreas.has(c)));
    const row = model ? model.map((c) => (c === '.' ? '.' : area)) : Array.from({ length: cols }, () => area);
    const at = nextArea ? rowsNow.findIndex((r) => r.includes(nextArea)) : -1;
    rowsNow.splice(at < 0 ? rowsNow.length : at, 0, row);
    styles[display] = { ...map, 'grid-template-areas': areas(rowsNow) };
  }
  return { ...grid, styles };
}

const uniqueArea = (grid: Branch, base: string): string => {
  const taken = new Set([...Object.values(grid.styles).flatMap((m) => parseAreas(m?.['grid-template-areas']).flat()), ...grid.children.map(areaName).filter(Boolean)]);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
};

/**
 * Place node `id` in its page layout grid, when it is a child of one without an area (just
 * inserted, for example): an empty area of its slot if the layout has one, otherwise a new row of
 * its own. Anything else is left as it is.
 */
export function placeInPageLayout(root: Branch, id: string): Branch {
  const hit = findParent(root, id);
  if (!hit || !layoutOf(hit.parent) || instanceRoleIn(root, hit.parent.id) === 'inside') return root;
  let grid = hit.parent;
  let index = hit.index;
  const node = grid.children[index];
  if (areaName(node)) return root;
  // Added after the footer (the end of the grid): it goes in before the footer instead.
  const footerAt = grid.children.findIndex((c) => partOf(inner(c))?.slot === 'footer');
  if (footerAt >= 0 && footerAt < index && partOf(inner(node))?.slot !== 'footer') {
    const rest = grid.children.filter((_, i) => i !== index);
    grid = { ...grid, children: [...rest.slice(0, footerAt), node, ...rest.slice(footerAt)] };
    index = footerAt;
  }
  const layout = layoutOf(grid)!;
  const part = partOf(inner(node));
  const slot = part?.slot ?? 'section';
  const used = new Set(grid.children.map(areaName).filter(Boolean));
  const named = new Set(Object.values(grid.styles).flatMap((m) => parseAreas(m?.['grid-template-areas']).flat()));
  const free = layout.areas.find((a) => a.slot === slot && !used.has(a.area) && named.has(a.area));
  let nextGrid = grid;
  let area = free?.area;
  if (!area) {
    area = uniqueArea(grid, part ? slot : 'area');
    nextGrid = addAreaRow(grid, index, area, slot);
  }
  const placed = free?.headingTop && shiftable(node) ? withTopHeading(node, free.headingTop) : node;
  const children = oneH1(nextGrid.children.map((c, i) => (i === index ? intoArea(area!, placed) : c)));
  return updateNode(root, grid.id, () => ({ ...nextGrid, children }));
}

/**
 * Rearrange the page layout grid `gridId` into layout `layoutId`. Parts already on the page move
 * into the new layout's areas of the same slot: first an area of the same name, then the area whose
 * own part it is, then the next free one. Areas left empty get the layout's own parts. Parts the new
 * layout has no room for are removed and listed in `removed`, so the editor can say what an undo
 * would bring back. Anything in the grid that isn't a part (text, other branches) stays, in rows of
 * its own before the footer. Headings follow the areas, so the page keeps one `<h1>`; component
 * instances are placed through a wrapper, since they take their styles from their component.
 */
export function changePageLayout(root: Branch, gridId: string, layoutId: string): { root: Branch; added: Part[]; removed: TreeNode[] } {
  const layout = getPageLayout(layoutId);
  const gridNode = findNode(root, gridId);
  if (!layout) throw new Error(`No page layout "${layoutId}". Layouts: ${PAGE_LAYOUTS.map((l) => l.id).join(', ')}`);
  if (!gridNode || !isBranch(gridNode)) throw new Error(`No branch "${gridId}" in the tree`);
  if (instanceRoleIn(root, gridId)) throw new Error('This grid is part of a component instance, which follows its component: change the layout in the component');
  const pool = pageAreas(gridNode).map((x) => ({ ...x, used: false }));
  const assigned = new Map<string, (typeof pool)[number]>();
  const claim = (match: (a: LayoutArea, x: (typeof pool)[number]) => boolean) => {
    for (const a of layout.areas) {
      if (assigned.has(a.area)) continue;
      const hit = pool.find((x) => !x.used && x.part?.slot === a.slot && match(a, x));
      if (hit) {
        hit.used = true;
        assigned.set(a.area, hit);
      }
    }
  };
  claim((a, x) => x.area === a.area);
  claim((a, x) => x.part!.id === a.part);
  claim(() => true);
  const added: Part[] = [];
  const children: TreeNode[] = layout.areas.map((a) => {
    const hit = assigned.get(a.area);
    // Headings follow the area: the content of a page with a hero starts at <h2>, without one at <h1>.
    const level = a.headingTop ?? topHeading(getPart(a.part)!.create());
    if (hit) return intoArea(a.area, shiftable(hit.content) ? withTopHeading(hit.content, level) : hit.content);
    const part = getPart(a.part)!;
    added.push(part);
    return placeArea(a, withTopHeading(part.create(), a.headingTop));
  });
  const removed = pool.filter((x) => !x.used && x.part).map((x) => x.content);
  let next: Branch = { ...gridNode, type: LAYOUT_TYPE_PREFIX + layout.id, name: `${layout.label} layout`, styles: cloneStyles(layout.grid), children };
  // Text and branches that aren't parts keep a row each, before the footer.
  const footerAt = layout.areas.findIndex((a) => a.slot === 'footer');
  for (const x of pool.filter((p) => !p.used && !p.part)) {
    if (!isBranch(x.content) && x.content.type === 'text' && !x.content.value.trim()) continue;
    const at = footerAt < 0 ? next.children.length : next.children.findIndex((c) => areaName(c) === layout.areas[footerAt].area);
    const index = at < 0 ? next.children.length : at;
    const area = uniqueArea(next, 'area');
    next = { ...next, children: [...next.children.slice(0, index), x.content, ...next.children.slice(index)] };
    next = addAreaRow(next, index, area, 'section');
    next = { ...next, children: next.children.map((c, i) => (i === index ? intoArea(area, c) : c)) };
  }
  next = { ...next, children: oneH1(next.children) };
  return { root: updateNode(root, gridId, () => next), added, removed };
}
