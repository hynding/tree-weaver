import { readFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { DISPLAY_IDS, TREE_WEAVER_PATCH_SCHEMA, TREE_WEAVER_SCHEMA, type DisplayId } from '@tree-weaver/core';
import { FORMATS, type FormatId } from '@tree-weaver/formats';
import { BLUEPRINTS, STARTERS, TEMPLATES } from '@tree-weaver/branches';
import { Tools, ToolError, type ToolOutput } from './tools';
import { Workspace } from './workspace';

export interface ServerOptions {
  /** Folder the tools may read and write (default: the current directory). */
  root?: string;
  /** Refuse every write; tools return documents instead. */
  readOnly?: boolean;
  /** Reported to clients. */
  version?: string;
}

export const INSTRUCTIONS = `Tree Weaver builds responsive web layouts as JSON trees. A forest (project) holds trees (layouts);
a tree is made of branches (HTML or SVG elements with classes, attributes, per-display styles and children)
and leaves (text, images, SVG shapes). Styles are keyed by display: "lg" is the base, and "xl", "tablet",
"mobile-landscape", "mobile-portrait" hold only overrides (phones inherit tablet).

Workflow: create_tree (from a template or compact shorthand) -> outline (paths like /1/0 and ids) ->
patch_tree (small edits by path or id; nodes may be shorthand such as "h2: Pricing" or "@card") ->
validate -> check_layout (problems per display, with fixes) and screenshot (see each display) or render_html, and export_component to hand the layout to a
React, Vue or Svelte codebase. Every in-place patch_tree saves the file as a version first: diff_versions shows
what an edit changed and restore_version rolls it back. Prefer the design kit's classes
(kit_manifest) and design tokens (list_tokens, set_tokens) over inline styles, and reusable components (list_components, insert_component, save_component) over repeating the same branch. For a whole page, a page layout template (catalog kind "parts") gives a grid of swappable headers, heroes, sidebars and footers that page_parts can swap. Read tree-weaver://guide/shorthand and tree-weaver://guide/patch
for the full syntax. File paths are relative to the server's workspace folder.`;

const FORMAT_IDS = FORMATS.map((f) => f.id) as [FormatId, ...FormatId[]];
const DISPLAY_ENUM = DISPLAY_IDS as unknown as [string, ...string[]];

const source = {
  path: z.string().optional().describe('A file in the workspace (.json, .yaml, .xml, .html, .md or .svg)'),
  document: z.string().optional().describe('The document text itself, instead of a path'),
  format: z.enum(FORMAT_IDS).optional().describe('Input format, when the extension or content does not make it clear'),
};
const treeRef = z.string().optional().describe('Which tree of a forest: id, name or 1-based number (default: the first)');
const output = z.string().optional().describe('Write the result to this workspace file instead of returning it');

function toResult(out: ToolOutput): CallToolResult {
  const content: CallToolResult['content'] = [{ type: 'text', text: out.text }];
  for (const img of out.images ?? []) {
    content.push({ type: 'text', text: img.label });
    content.push({ type: 'image', data: img.data, mimeType: img.mimeType });
  }
  // Big documents are already in the text; keep the structured copy small.
  const data = out.data && 'document' in out.data ? { ...out.data, document: undefined } : out.data;
  return data ? { content, structuredContent: JSON.parse(JSON.stringify(data)) as Record<string, unknown> } : { content };
}

function wrap<A>(fn: (args: A) => ToolOutput | Promise<ToolOutput>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return toResult(await fn(args));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text', text: err instanceof ToolError ? message : `Error: ${message}` }], isError: true };
    }
  };
}

async function readDoc(name: string): Promise<string> {
  // Built package: dist/docs/<name>. In the repository: ../../../docs/<name>.
  for (const url of [new URL(`./docs/${name}`, import.meta.url), new URL(`../../../docs/${name}`, import.meta.url)]) {
    try {
      return await readFile(url, 'utf8');
    } catch {
      // try the next place
    }
  }
  return `See https://github.com/hynding/tree-weaver/blob/main/docs/${name}`;
}

/** An MCP server with Tree Weaver's tools, resources and prompts. Connect it to any transport. */
export function createServer(options: ServerOptions = {}): McpServer {
  const ws = new Workspace(options.root ?? process.cwd(), options.readOnly);
  const tools = new Tools(ws);
  const server = new McpServer({ name: 'tree-weaver', title: 'Tree Weaver', version: options.version ?? '0.1.0' }, { instructions: INSTRUCTIONS });
  const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
  const reads = { readOnlyHint: true, openWorldHint: false };

  server.registerTool(
    'create_tree',
    {
      title: 'Create a tree',
      description:
        'Start a tree from a template or from compact shorthand, with the Weaver Basic starter kit, or a whole forest from a starter (a template gallery entry with its own design tokens, components and trees). Writes it to "path" (refuses to overwrite unless "overwrite" is true), or returns it. The result includes the outline with paths and ids.',
      inputSchema: {
        path: z.string().optional().describe('Workspace file to write, e.g. "home.tree.json" (the extension picks the format)'),
        template: z.enum(TEMPLATES.map((t) => t.id) as [string, ...string[]]).optional().describe('Template to start from (default "blank")'),
        starter: z
          .enum(STARTERS.map((t) => t.id) as [string, ...string[]])
          .optional()
          .describe('Starter forest from the template gallery instead of a tree template: dashboard, landing or form. Writes a forest with its own tokens and components (no starter kit)'),
        shorthand: z
          .union([z.string(), z.array(z.unknown()), z.record(z.string(), z.unknown())])
          .optional()
          .describe('A shorthand document instead of a template: a list of page nodes, e.g. ["h1: Hello", {"grid": 3, "children": ["@card", "@card", "@card"]}], or {"tree": {"name": ..., "root": [...]}}. JSON/YAML text also works'),
        name: z.string().optional().describe('Name of the tree (and forest)'),
        forest: z.boolean().optional().describe('Wrap the tree in a forest'),
        starterKit: z.boolean().optional().describe('Include the Weaver Basic design kit (default true)'),
        format: z.enum(FORMAT_IDS).optional().describe('Output format when there is no path or extension (default json)'),
        overwrite: z.boolean().optional().describe('Replace an existing file'),
      },
      annotations: { ...writes, title: 'Create a tree' },
    },
    wrap((args) => tools.createTree(args)),
  );

  server.registerTool(
    'outline',
    {
      title: 'Outline a tree',
      description: 'List every branch and leaf of a tree with its path (/1/0) and id (#b_...). Use these as "target" and "parent" in patch_tree.',
      inputSchema: { ...source, tree: treeRef },
      annotations: { ...reads, title: 'Outline a tree' },
    },
    wrap((args) => tools.outline(args)),
  );

  server.registerTool(
    'patch_tree',
    {
      title: 'Edit a tree',
      description:
        'Apply operations to a tree, in order, all or nothing: insert, replace, remove, move, duplicate, wrap, update, setStyles, setText. Nodes may be shorthand. Targets are paths ("/1/0") or ids. Writes the file back (or to "output"); with "document" it returns the result. Example ops: [{"op":"insert","parent":"/1","node":"h2: Pricing"},{"op":"setStyles","target":"/1","styles":{"padding":"4rem 0","tablet":{"padding":"2rem 0"}}},{"op":"setText","target":"/0/0","value":"Welcome"}]. Schema: tree-weaver://schema/patch.',
      inputSchema: {
        ...source,
        ops: z.union([z.array(z.record(z.string(), z.unknown())), z.string()]).describe('The operations, as a list (or its JSON/YAML text)'),
        tree: treeRef,
        dryRun: z.boolean().optional().describe('Check and describe the changes without writing'),
        output,
        label: z.string().optional().describe('What this edit does, e.g. "add pricing section"; names the version saved before it'),
        keepVersion: z.boolean().optional().describe('Save the file as a version before changing it in place (default true), so restore_version can roll the edit back'),
      },
      annotations: { ...writes, title: 'Edit a tree' },
    },
    wrap((args) => tools.patchTree(args)),
  );

  server.registerTool(
    'validate',
    {
      title: 'Validate a document',
      description: 'Strictly check a forest or tree. Every problem comes with a path and a fix hint. JSON and YAML are checked as written; other formats are imported first.',
      inputSchema: { ...source, strict: z.boolean().optional().describe('Count warnings as errors') },
      annotations: { ...reads, title: 'Validate a document' },
    },
    wrap((args) => tools.validate(args)),
  );

  server.registerTool(
    'render_html',
    {
      title: 'Render HTML',
      description: 'Render a tree as a standalone HTML page with its design kits and responsive CSS inlined. Returns the HTML, or writes it to "output".',
      inputSchema: { ...source, tree: treeRef, output, kits: z.array(z.string()).optional().describe('Extra .css files in the workspace to add as design kits') },
      annotations: { ...writes, readOnlyHint: false, title: 'Render HTML' },
    },
    wrap((args) => tools.renderHtml(args)),
  );

  server.registerTool(
    'export_component',
    {
      title: 'Export a component',
      description:
        'Turn a tree (or a reusable component, with "component") into source code for a codebase: a React (.jsx/.tsx), Vue or Svelte component, an HTML page with CSS files, a SwiftUI view (.swift) or a Flutter widget (.dart). For web frameworks, styles become a CSS file with readable class names, or Tailwind classes with displays as responsive variants; design kits go to kits.css. SwiftUI and Flutter write one file with the styles (and design kit rules on single classes) built in, switching layout by screen width. Returns every file, or writes them into "outputDir".',
      inputSchema: {
        ...source,
        framework: z.enum(['react', 'vue', 'svelte', 'html', 'swiftui', 'flutter']).describe('What to write'),
        styling: z.enum(['css', 'tailwind']).optional().describe('css (default): a stylesheet with generated classes; tailwind: utility classes. Ignored for swiftui and flutter'),
        tree: treeRef,
        component: z
          .string()
          .optional()
          .describe('Export a reusable component of the forest (name or id, see list_components) instead of a tree: its props become component props and its variants a variant prop'),
        name: z.string().optional().describe('Component name (default: from the tree name, in PascalCase)'),
        typescript: z.boolean().optional().describe('React only: write .tsx'),
        outputDir: z.string().optional().describe('Workspace folder to write the files into, instead of returning them'),
        kits: z.array(z.string()).optional().describe('Extra .css files in the workspace to add as design kits'),
      },
      annotations: { ...writes, readOnlyHint: false, title: 'Export a component' },
    },
    wrap((args) => tools.exportComponent(args)),
  );

  server.registerTool(
    'convert',
    {
      title: 'Convert a document',
      description: 'Convert between json, yaml, xml, html, markdown and svg. Forests stay forests in json, yaml and xml; the other formats take one tree.',
      inputSchema: { ...source, to: z.enum(FORMAT_IDS).describe('Format to write'), tree: treeRef, output },
      annotations: { ...writes, title: 'Convert a document' },
    },
    wrap((args) => tools.convert(args)),
  );

  server.registerTool(
    'check_layout',
    {
      title: 'Check a layout',
      description:
        'Find layout and accessibility problems on every display: what overflows sideways, low contrast (with the design kits applied), images without alt text or that fail to load, heading order, links, buttons and form fields without a name, duplicate ids, empty branches and fixed widths wider than a display. Each issue has a path, the displays it shows on and a fix. Renders in headless Chromium when Playwright is installed (render: false skips that); otherwise checks the tree alone. Checks every tree of a forest unless "tree" is given.',
      inputSchema: {
        ...source,
        tree: z.string().optional().describe('Which tree of a forest: id, name or 1-based number (default: every tree)'),
        render: z.boolean().optional().describe('true: render in Chromium (fail without Playwright); false: tree-only checks; default: render when possible'),
        displays: z.array(z.enum(DISPLAY_ENUM)).optional().describe('Displays to render (default: all)'),
        kits: z.array(z.string()).optional().describe('Extra .css files in the workspace to add as design kits'),
      },
      annotations: { ...reads, title: 'Check a layout' },
    },
    wrap((args) => tools.checkLayout({ ...args, displays: args.displays as DisplayId[] | undefined })),
  );

  server.registerTool(
    'screenshot',
    {
      title: 'Screenshot a tree',
      description:
        'Render a tree in headless Chromium and return a PNG per display, plus page height and sideways overflow. Use it to check responsive layouts. Default displays: lg, tablet, mobile-portrait. Needs Playwright installed next to the server.',
      inputSchema: {
        ...source,
        tree: treeRef,
        displays: z.array(z.enum(DISPLAY_ENUM)).optional().describe(`Displays to capture: ${DISPLAY_IDS.join(', ')}`),
        fullPage: z.boolean().optional().describe('Capture the whole page, not just the first screen (default true)'),
        kits: z.array(z.string()).optional().describe('Extra .css files in the workspace to add as design kits'),
      },
      annotations: { ...reads, title: 'Screenshot a tree' },
    },
    wrap((args) => tools.screenshot(args as Parameters<Tools['screenshot']>[0])),
  );

  server.registerTool(
    'list_versions',
    {
      title: 'List saved versions',
      description: 'List the saved versions of a workspace file, oldest first. patch_tree saves one automatically before each in-place edit; save_version saves a named one. Versions live in .tree-weaver/<file>.versions.json next to the file.',
      inputSchema: { path: z.string().describe('A document in the workspace') },
      annotations: { ...reads, title: 'List saved versions' },
    },
    wrap((args) => tools.listVersions(args)),
  );

  server.registerTool(
    'save_version',
    {
      title: 'Save a version',
      description: 'Save a workspace file as it is now as a named version, to compare with or come back to later.',
      inputSchema: { path: z.string().describe('A document in the workspace'), name: z.string().optional().describe('A name, e.g. "before redesign"') },
      annotations: { ...writes, title: 'Save a version' },
    },
    wrap((args) => tools.saveVersion(args)),
  );

  server.registerTool(
    'diff_versions',
    {
      title: 'Compare versions',
      description:
        'List what changed from a saved version to the current file (or to another version): nodes added, removed, moved or changed (styles per display, classes, attributes, text), trees and kits. Default: from the newest version, which after patch_tree shows exactly what the patch did.',
      inputSchema: {
        path: z.string().describe('A document in the workspace'),
        version: z.string().optional().describe('Version to compare from: id, name, "latest", a number from list_versions, or -1, -2... (default: latest)'),
        against: z.string().optional().describe('Compare with this version instead of the current file'),
      },
      annotations: { ...reads, title: 'Compare versions' },
    },
    wrap((args) => tools.diffVersions(args)),
  );

  server.registerTool(
    'restore_version',
    {
      title: 'Restore a version',
      description: 'Write a saved version back to the file, rolling back later edits. The file as it was is saved as a version first, so a restore can be undone.',
      inputSchema: { path: z.string().describe('A document in the workspace'), version: z.string().describe('Id, name, "latest", a number from list_versions, or -1, -2...') },
      annotations: { ...writes, destructiveHint: true, title: 'Restore a version' },
    },
    wrap((args) => tools.restoreVersion(args)),
  );

  server.registerTool(
    'diff',
    {
      title: 'Compare two documents',
      description: 'List what changed between two documents (files or text): nodes added, removed, moved or changed, trees and kits. Nodes are matched by id.',
      inputSchema: {
        before: z.object(source).describe('The older document: { path } or { document }'),
        after: z.object(source).describe('The newer document: { path } or { document }'),
      },
      annotations: { ...reads, title: 'Compare two documents' },
    },
    wrap((args) => tools.diff(args)),
  );

  server.registerTool(
    'catalog',
    {
      title: 'List building blocks',
      description: 'List the blueprints (ready-made branches such as card, hero, grid-3, table), tree templates, starter forests (the template gallery), displays or file formats.',
      inputSchema: { kind: z.enum(['blueprints', 'templates', 'starters', 'parts', 'displays', 'formats']).describe('What to list (parts: page layouts and their swappable parts)') },
      annotations: { ...reads, title: 'List building blocks' },
    },
    wrap((args) => tools.catalog(args)),
  );

  const tokenKinds = ['color', 'space', 'radius', 'font-family', 'font-size', 'font-weight', 'line-height', 'shadow', 'other'] as const;
  const branchRef = z.string().describe('A branch: its id, or a path from outline such as /0/2');
  const keepVersion = z.boolean().optional().describe('Save the file as a version before changing it in place (default true)');
  server.registerTool(
    'list_components',
    {
      title: 'List components',
      description:
        'List a forest\'s reusable components: their props (with types and defaults), variants and how many instances use them. Prefer inserting a component over rebuilding the same branch again.',
      inputSchema: { ...source },
      annotations: { ...reads, title: 'List components' },
    },
    wrap((args) => tools.listComponents(args)),
  );

  server.registerTool(
    'save_component',
    {
      title: 'Save a component',
      description:
        'Save a branch of a tree as a reusable component of the forest. The branch becomes its first instance. Props are {{name}} placeholders in its text, attribute values, image URLs or class names (a branch with data-show-if="name" shows only when the prop is set); variants are named style overrides per display. Edits the file in place unless output is given; saves a version first.',
      inputSchema: {
        ...source,
        branch: branchRef,
        name: z.string().optional().describe('Component name (default: the branch name)'),
        description: z.string().optional(),
        tree: treeRef,
        output,
        keepVersion,
      },
      annotations: { ...writes, title: 'Save a component' },
    },
    wrap((args) => tools.saveComponent(args)),
  );

  server.registerTool(
    'page_parts',
    {
      title: 'Page layouts and parts',
      description:
        'Work with a page built from a page layout template (blog-sidebar, magazine, saas …; catalog kind "parts"): "show" lists its layout and the part in each grid area; "swap" replaces a part (target: id or outline path) with another part of the same slot, keeping its grid area and heading level; "layout" moves the page\'s parts into another page layout, adding parts for empty areas and removing ones with no area. Edits the file in place unless output is given; saves a version first.',
      inputSchema: {
        ...source,
        action: z.enum(['show', 'swap', 'layout']).optional().describe('What to do (default: show)'),
        target: z.string().optional().describe('swap: the part to replace, by id or outline path'),
        part: z.string().optional().describe('swap: the part to put in its place, e.g. "header-centered"'),
        layout: z.string().optional().describe('layout: the page layout to move to, e.g. "magazine"'),
        tree: treeRef,
        output,
        keepVersion,
      },
      annotations: { ...writes, title: 'Page layouts and parts' },
    },
    wrap((args) => tools.pageParts(args as Parameters<typeof tools.pageParts>[0])),
  );

  server.registerTool(
    'insert_component',
    {
      title: 'Insert a component',
      description:
        'Insert an instance of a reusable component into a tree. The instance stays linked: it is re-expanded from the component whenever the component changes, so do not patch inside it; change its props, its variants or the component instead. Edits the file in place unless output is given; saves a version first.',
      inputSchema: {
        ...source,
        component: z.string().describe('Component name or id (see list_components)'),
        parent: z.string().optional().describe("Branch to insert into: id or outline path (default: the tree's root)"),
        index: z.number().int().min(0).optional().describe('Position among the parent\'s children (default: last)'),
        props: z.record(z.string(), z.string()).optional().describe('Prop values, e.g. {"title": "Hello", "badge": "true"}; unset props use their defaults'),
        variants: z
          .record(z.string(), z.string())
          .optional()
          .describe('Variant per display, e.g. {"lg": "row", "mobile-portrait": "stacked"}; displays left out inherit like styles do, and "-" means the base look'),
        tree: treeRef,
        output,
        keepVersion,
      },
      annotations: { ...writes, title: 'Insert a component' },
    },
    wrap((args) => tools.insertComponent(args as Parameters<typeof tools.insertComponent>[0])),
  );

  server.registerTool(
    'list_tokens',
    {
      title: 'List design tokens',
      description:
        'List a document\'s design tokens: the :root custom properties of its kits (colours, spacing, type), with edits on top, their kinds and resolved values. Style with var(--token) so exports keep the names (DesignTokens in SwiftUI/Flutter, theme utilities in Tailwind, tokens.json).',
      inputSchema: { ...source },
      annotations: { ...reads, title: 'List design tokens' },
    },
    wrap((args) => tools.listTokens(args)),
  );

  server.registerTool(
    'set_tokens',
    {
      title: 'Edit design tokens',
      description:
        'Set or add design tokens (written to the document\'s token kit, which wins over the other kits) or reset edits back to the kit values. Every use of var(--token) in the canvas and every export follows. Edits the file in place unless output is given; saves a version first.',
      inputSchema: {
        ...source,
        tokens: z
          .array(
            z.object({
              name: z.string().describe('Custom property, e.g. --brand (the leading -- is optional)'),
              value: z.string().describe('Any CSS value, e.g. #2f6f4f, 1.5rem or var(--other)'),
              kind: z.enum(tokenKinds).optional().describe('Optional; inferred from the name and value when left out'),
              description: z.string().optional(),
            }),
          )
          .optional(),
        reset: z.array(z.string()).optional().describe('Token names whose edits to drop'),
        output,
        keepVersion: z.boolean().optional().describe('Save the file as a version before changing it in place (default true)'),
      },
      annotations: { ...writes, title: 'Edit design tokens' },
    },
    wrap((args) => tools.setTokens(args)),
  );

  server.registerTool(
    'kit_manifest',
    {
      title: 'List design kit classes',
      description: 'List the classes, design tokens and media queries of .css files, or of the design kits inside documents. Use these classes instead of inventing inline styles.',
      inputSchema: { paths: z.array(z.string()).min(1).describe('.css files or documents in the workspace') },
      annotations: { ...reads, title: 'List design kit classes' },
    },
    wrap((args) => tools.kitManifest(args)),
  );

  /* ------------------------------------------------------------ resources */

  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const resources: { name: string; uri: string; title: string; description: string; mimeType: string; read: () => Promise<string> | string }[] = [
    { name: 'document-schema', uri: 'tree-weaver://schema/document', title: 'Document JSON Schema', description: 'Draft 2020-12 schema for forests, trees, branches, leaves and kits', mimeType: 'application/schema+json', read: () => json(TREE_WEAVER_SCHEMA) },
    { name: 'patch-schema', uri: 'tree-weaver://schema/patch', title: 'Patch JSON Schema', description: 'Schema for patch_tree operations', mimeType: 'application/schema+json', read: () => json(TREE_WEAVER_PATCH_SCHEMA) },
    { name: 'format-guide', uri: 'tree-weaver://guide/format', title: 'Format guide', description: 'The model, displays and cascade, layout recipes, kits, validation', mimeType: 'text/markdown', read: () => readDoc('format.md') },
    { name: 'shorthand-guide', uri: 'tree-weaver://guide/shorthand', title: 'Shorthand guide', description: 'Compact authoring syntax for nodes and documents', mimeType: 'text/markdown', read: () => readDoc('shorthand.md') },
    { name: 'patch-guide', uri: 'tree-weaver://guide/patch', title: 'Patch guide', description: 'Every patch operation with examples', mimeType: 'text/markdown', read: () => readDoc('patch.md') },
    { name: 'export-guide', uri: 'tree-weaver://guide/export', title: 'Component export guide', description: 'React, Vue, Svelte and HTML exports, class naming and Tailwind display variants', mimeType: 'text/markdown', read: () => readDoc('export.md') },
    { name: 'tokens-guide', uri: 'tree-weaver://guide/tokens', title: 'Design tokens guide', description: 'Kit :root variables as tokens, editing them, and how each export names them', mimeType: 'text/markdown', read: () => readDoc('tokens.md') },
    { name: 'components-guide', uri: 'tree-weaver://guide/components', title: 'Components guide', description: 'Reusable components: props, variants per display, instances and exports', mimeType: 'text/markdown', read: () => readDoc('components.md') },
    { name: 'checks-guide', uri: 'tree-weaver://guide/checks', title: 'Layout checks guide', description: 'Every check_layout rule and how rendered checks work', mimeType: 'text/markdown', read: () => readDoc('checks.md') },
    { name: 'blueprints', uri: 'tree-weaver://catalog/blueprints', title: 'Blueprints', description: 'Ready-made branches', mimeType: 'application/json', read: () => json(BLUEPRINTS.map(({ id, label, category, description }) => ({ id, label, category, description }))) },
    { name: 'starters', uri: 'tree-weaver://catalog/starters', title: 'Starter forests', description: 'Template gallery forests for create_tree "starter"', mimeType: 'application/json', read: () => json(STARTERS.map(({ id, label, description, trees, components }) => ({ id, label, description, trees, components }))) },
    { name: 'parts', uri: 'tree-weaver://catalog/parts', title: 'Page layouts and parts', description: 'Page layout templates and the swappable parts they are built from', mimeType: 'application/json', read: () => json(tools.catalog({ kind: 'parts' }).data) },
    { name: 'templates', uri: 'tree-weaver://catalog/templates', title: 'Templates', description: 'Tree templates for create_tree', mimeType: 'application/json', read: () => json(TEMPLATES.map(({ id, label, description }) => ({ id, label, description }))) },
  ];
  for (const r of resources) {
    server.registerResource(r.name, r.uri, { title: r.title, description: r.description, mimeType: r.mimeType }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: r.mimeType, text: await r.read() }],
    }));
  }

  /* -------------------------------------------------------------- prompts */

  server.registerPrompt(
    'build_layout',
    {
      title: 'Build a layout',
      description: 'Plan and build a responsive page as a Tree Weaver tree, checking it on every display.',
      argsSchema: { brief: z.string().describe('What the page is for and what it should contain'), path: z.string().optional().describe('File to write (default page.tree.json)') },
    },
    ({ brief, path }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Build this page with the Tree Weaver tools: ${brief}

1. Read tree-weaver://guide/shorthand, then call create_tree with "path": "${path ?? 'page.tree.json'}" and a shorthand list of sections (use blueprints such as "@navbar", "@hero", {"grid": 3, ...}, "@footer").
2. Call kit_manifest on the file and prefer its classes.
3. Refine with patch_tree (setText, setStyles with tablet / mobile-portrait overrides, insert).
4. Run validate and fix every error.
5. Call screenshot and fix anything that overflows or looks wrong on a display, then summarize.`,
          },
        },
      ],
    }),
  );

  return server;
}
