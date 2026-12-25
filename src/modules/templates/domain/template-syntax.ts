/**
 * A small, safe template language for reusable AI prompts. No eval, no code:
 *
 *   {{product}}                 required variable
 *   {{tone|friendly}}           optional, with a default
 *   {{#if price}}…{{/if}}       block shown only when `price` has a value
 *   {{#if price}}…{{else}}…{{/if}}
 *
 * Shared by the browser (live form and error markers) and the server.
 */

export interface SyntaxError {
  message: string;
  index: number;
  line: number;
  column: number;
}

export type TemplateNode =
  | { type: "text"; value: string }
  | { type: "var"; name: string; defaultValue: string | null; index: number }
  | { type: "if"; name: string; then: TemplateNode[]; otherwise: TemplateNode[]; index: number };

export interface TemplateVariable {
  name: string;
  /** Needed for every render (used outside any if block, without a default). */
  required: boolean;
  defaultValue: string | null;
  /** Used as an if condition. */
  condition: boolean;
}

export interface ParseResult {
  nodes: TemplateNode[];
  errors: SyntaxError[];
  variables: TemplateVariable[];
}

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
export const MAX_TEMPLATE_LENGTH = 10_000;

function position(source: string, index: number): { line: number; column: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source[i] === "\n") {
      line += 1;
      col = 1;
    } else col += 1;
  }
  return { line, column: col };
}

export function parseTemplate(source: string): ParseResult {
  const errors: SyntaxError[] = [];
  const fail = (message: string, index: number) => errors.push({ message, index, ...position(source, index) });
  if (source.length > MAX_TEMPLATE_LENGTH) {
    fail(`Templates can be at most ${MAX_TEMPLATE_LENGTH.toLocaleString("en-IN")} characters.`, MAX_TEMPLATE_LENGTH);
    return { nodes: [], errors, variables: [] };
  }

  const root: TemplateNode[] = [];
  // Stack of open if blocks: where new nodes go, and whether we are in the else branch.
  const stack: Array<{ node: Extract<TemplateNode, { type: "if" }>; inElse: boolean }> = [];
  const target = (): TemplateNode[] => {
    const top = stack.at(-1);
    if (!top) return root;
    return top.inElse ? top.node.otherwise : top.node.then;
  };

  let i = 0;
  while (i < source.length) {
    const open = source.indexOf("{{", i);
    if (open === -1) {
      target().push({ type: "text", value: source.slice(i) });
      break;
    }
    if (open > i) target().push({ type: "text", value: source.slice(i, open) });
    const close = source.indexOf("}}", open + 2);
    const nextOpen = source.indexOf("{{", open + 2);
    if (close === -1 || (nextOpen !== -1 && nextOpen < close)) {
      fail("This {{ is never closed with }}.", open);
      // Keep the rest as text so the user can still see it.
      target().push({ type: "text", value: source.slice(open, nextOpen === -1 ? undefined : nextOpen) });
      i = nextOpen === -1 ? source.length : nextOpen;
      continue;
    }
    const raw = source.slice(open + 2, close);
    const tag = raw.trim();
    i = close + 2;

    if (tag === "") {
      fail("Empty {{ }}: write a variable name inside.", open);
      continue;
    }
    if (tag.startsWith("#")) {
      const m = /^#(\w+)\s*(.*)$/.exec(tag);
      if (!m || m[1] !== "if") {
        fail(`Unknown block "${tag.split(/\s/)[0]}". Only {{#if name}} is supported.`, open);
        continue;
      }
      const name = m[2]!.trim();
      if (!name) {
        fail("{{#if}} needs a variable name, like {{#if price}}.", open);
        continue;
      }
      if (!NAME_RE.test(name)) {
        fail(`"${name}" is not a valid variable name. Use letters, numbers and _ only.`, open);
        continue;
      }
      const node: Extract<TemplateNode, { type: "if" }> = { type: "if", name, then: [], otherwise: [], index: open };
      target().push(node);
      stack.push({ node, inElse: false });
      continue;
    }
    if (tag === "else") {
      const top = stack.at(-1);
      if (!top) fail("{{else}} is outside an {{#if}} block.", open);
      else if (top.inElse) fail("This {{#if}} block already has an {{else}}.", open);
      else top.inElse = true;
      continue;
    }
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim();
      if (name !== "if") {
        fail(`Unknown closing tag {{${tag}}}. Use {{/if}}.`, open);
        continue;
      }
      if (!stack.pop()) fail("{{/if}} has no matching {{#if}}.", open);
      continue;
    }
    const pipe = tag.indexOf("|");
    const name = (pipe === -1 ? tag : tag.slice(0, pipe)).trim();
    const defaultValue = pipe === -1 ? null : tag.slice(pipe + 1).trim();
    if (!NAME_RE.test(name)) {
      fail(`"${name}" is not a valid variable name. Use letters, numbers and _ only, starting with a letter.`, open);
      continue;
    }
    target().push({ type: "var", name, defaultValue: defaultValue === "" ? null : defaultValue, index: open });
  }
  for (const open of stack) fail(`{{#if ${open.node.name}}} is never closed with {{/if}}.`, open.node.index);

  return { nodes: root, errors, variables: collectVariables(root) };
}

function collectVariables(nodes: TemplateNode[]): TemplateVariable[] {
  const map = new Map<string, TemplateVariable>();
  const visit = (list: TemplateNode[], insideIf: boolean) => {
    for (const n of list) {
      if (n.type === "var") {
        const v = map.get(n.name) ?? { name: n.name, required: false, defaultValue: null, condition: false };
        if (n.defaultValue !== null && v.defaultValue === null) v.defaultValue = n.defaultValue;
        if (!insideIf && n.defaultValue === null) v.required = true;
        map.set(n.name, v);
      } else if (n.type === "if") {
        const v = map.get(n.name) ?? { name: n.name, required: false, defaultValue: null, condition: false };
        v.condition = true;
        map.set(n.name, v);
        visit(n.then, true);
        visit(n.otherwise, true);
      }
    }
  };
  visit(nodes, false);
  // A variable with a default is never required.
  for (const v of map.values()) if (v.defaultValue !== null) v.required = false;
  return [...map.values()];
}

export interface RenderResult {
  text: string;
  missing: string[];
  unknown: string[];
  errors: SyntaxError[];
}

/** Renders with the given values. Empty or whitespace-only values count as missing. */
export function renderTemplate(source: string, values: Record<string, string | null | undefined>): RenderResult {
  const parsed = parseTemplate(source);
  const present = (name: string) => typeof values[name] === "string" && values[name]!.trim() !== "";
  const missing = new Set<string>();
  const render = (list: TemplateNode[]): string =>
    list
      .map((n) => {
        if (n.type === "text") return n.value;
        if (n.type === "var") {
          if (present(n.name)) return values[n.name]!.trim();
          if (n.defaultValue !== null) return n.defaultValue;
          missing.add(n.name);
          return "";
        }
        return present(n.name) ? render(n.then) : render(n.otherwise);
      })
      .join("");
  const text = parsed.errors.length ? "" : render(parsed.nodes).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const known = new Set(parsed.variables.map((v) => v.name));
  const unknown = Object.keys(values).filter((k) => !known.has(k) && present(k));
  return { text, missing: [...missing], unknown, errors: parsed.errors };
}
