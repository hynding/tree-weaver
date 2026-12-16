# Page layouts and parts

Page layouts are tree templates modelled on the page structures that popular WordPress themes and
well-known sites use. Each one is a CSS grid with named areas (`header`, `hero`, `main`, `aside`,
`footer` …) that rearranges per display, and each area holds a **part**: a ready-made header, hero,
content block, sidebar, section band or footer. Parts of the same slot are interchangeable, so you
can start from a layout and swap any piece for another, or move a whole page into a different layout
and keep its parts.

The layouts and parts are original designs that follow common patterns. They use no theme's code,
names or artwork.

## Page layouts

| Layout | Modelled on | Areas (default part) |
| --- | --- | --- |
| `blog-sidebar`: Blog with sidebar | The classic layout of lightweight multipurpose themes | header (Classic), main (Post list), aside (Blog widgets), footer (Link columns) |
| `magazine`: Magazine | News and magazine themes | header (Masthead), hero (Featured posts), main (Category blocks), aside (Blog widgets), newsletter, footer |
| `business`: Business | Business starter sites | header, hero (Split), features, numbers, testimonials, cta, footer |
| `saas`: SaaS product | Software product sites | header (With button), hero (Centered), logos, features, pricing, faq, footer (With sign-up) |
| `portfolio`: Portfolio | Designer portfolios and studio themes | header (Minimal), hero (Big statement), main (Project gallery), footer (Centered) |
| `docs`: Documentation | Documentation and knowledge-base sites | header (With search), main (Docs page), nav (Section menu), toc (On this page), footer |
| `shop`: Online shop | Storefront themes | header (With search), hero (Sale banner), aside (Shop filters), main (Product grid), footer |
| `listings`: Listings | Rental and directory marketplaces | header, hero (Search banner), categories, main (Listing cards), footer |
| `story`: Long-form story | Long-form reading platforms | header (Minimal), main (Article), newsletter, footer |
| `local`: Restaurant | Restaurant, café and local business themes | header (Centered), hero (Cover image), menu, reviews, visit, footer (Centered) |

Sidebars sit beside the content on desktops and drop below it on tablets and phones, except the
documentation menu, which moves above the guide so readers can find their way first. Full-width
bands (headers, heroes, sections, footers) span the whole grid and center their content in a
container. Every layout passes the [layout checks](checks.md) on every display.

## Parts

42 parts in six slots. `tree-weaver parts` lists them all.

| Slot | Parts |
| --- | --- |
| Header | Classic, Centered, Split menu, Masthead, With button, With search, Minimal |
| Hero | Centered, Split, Cover image, Featured posts, Big statement, Search banner, Sale banner |
| Content | Post list, Post grid, Category blocks, Article, Docs page, Project gallery, Product grid, Listing cards |
| Sidebar | Blog widgets, Section menu, On this page, Shop filters, Author profile |
| Section | Feature cards, Logo strip, Testimonials, Pricing table, Call to action, FAQ, Newsletter, Numbers, Category chips, Menu, Hours and location |
| Footer | Simple, Link columns, Centered, With sign-up |

Parts style themselves with inline styles that use the Weaver Basic tokens with fallbacks
(`var(--tw-space-3, 1rem)`, `var(--tw-color-accent, #2f6f4f)`), so they look right in any forest and
follow its tokens. A part's root branch has `type: "part:<id>"` and the layout grid
`type: "layout:<id>"`; that is how a saved, exported or imported page stays swappable.

## Swapping

- **Swap a part**: the new part takes the old one's place in the grid (its `grid-area`, `order` and
  other placement styles on every display) and its heading level, so a hero's `<h1>` stays an `<h1>`.
  The content of the old part is replaced; undo brings it back.
- **Change the layout**: parts already on the page move into the new layout's areas of the same slot:
  an area of the same name first, then the area the part is the default for, then any free one.
  Areas left empty get the layout's own part, and parts the new layout has no area for are removed
  (undo brings them back). Anything in the grid that isn't a part, such as text or your own
  branches, stays, in a full-width row before the footer. Headings follow the area, so the page
  keeps one `<h1>`.
- **Adding to a page**: a part or branch added to the layout grid gets an empty area of its slot,
  or a new row of its own (before the footer, full width for bands, in the content columns for
  content and sidebars), so nothing lands in a gutter.
- **Component instances**: a part saved as a [component](components.md) swaps and moves like any
  other. An instance takes its styles from its component, so the layout places it through a small
  wrapper (`type: "layout-area"`) that holds the grid area; its headings stay as the component has
  them.

## In the editor

- **Forest → Plant tree** lists the page layouts under *Page layouts*.
- **Branches → Page layouts and parts → Browse** opens the gallery, with a live preview of every
  layout and part. Start a new tree from a layout, move the current page into it, or insert a part.
  The parts are also in the palette, grouped by slot, to click or drag in.
- **Inspector → Part**: select anything inside a part to see which one it is. The arrows step
  through the other parts of its slot, **Swap** opens the gallery on that slot, and **Layout**
  moves the page into another layout.

## CLI

```sh
tree-weaver parts                                   # the layouts and parts
tree-weaver parts --slot header                     # one slot
tree-weaver new blog.json --template blog-sidebar   # a page from a layout
tree-weaver parts blog.json                         # its layout and the part in each area
tree-weaver parts blog.json swap /0/0 header-masthead
tree-weaver parts blog.json layout magazine
```

`swap` and `layout` save the file as a version first, like `patch`.

## MCP

`catalog` with `kind: "parts"` (or `tree-weaver://catalog/parts`) lists the layouts and parts.
`create_tree` with a layout as its `template` starts a page, and `page_parts` shows it
(`action: "show"`), swaps a part (`"swap"`, with `target` and `part`) or moves it to another layout
(`"layout"`, with `layout`).

## Code

From `@tree-weaver/branches`: `PAGE_LAYOUTS`, `getPageLayout(id).create(name, { area: partId })`,
`PARTS`, `PART_SLOTS`, `partsForSlot(slot)`, `getPart(id).create()`, `swapPart(root, id, partId)`,
`changePageLayout(root, gridId, layoutId)`, and `findPart` / `findPageLayout` / `partOf` / `layoutOf`
to find them in a tree.
