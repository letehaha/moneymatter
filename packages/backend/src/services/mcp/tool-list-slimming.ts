import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Formats a client already understands by name. The generated JSON Schema also spells each one
 * out as a regular expression (about 150 bytes per UUID, 400 per date), repeated on every id
 * and date field of every tool. The server still validates with the full schema when a tool is
 * called; only the advertised copy drops the expression.
 *
 * `date-time` is not in the set: zod accepts only a UTC time (ending in Z) there, which is
 * stricter than the format's name says, and its pattern is the one place a client can read
 * that rule.
 */
const SELF_DESCRIBING_FORMATS = new Set(['uuid', 'date']);

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Returns a copy of `schema` without the `pattern` that sits next to a uuid or date `format`. */
export function slimToolListSchema<T>({ schema }: { schema: T }): T {
  return slimValue({ value: schema as JsonValue }) as T;
}

function slimValue({ value }: { value: JsonValue }): JsonValue {
  if (Array.isArray(value)) return value.map((item) => slimValue({ value: item }));
  if (value === null || typeof value !== 'object') return value;

  const dropPattern = typeof value.format === 'string' && SELF_DESCRIBING_FORMATS.has(value.format);
  const slimmed: { [key: string]: JsonValue } = {};
  for (const [key, child] of Object.entries(value)) {
    // `pattern` is a keyword only when its value is a string; a property can be named `pattern`.
    if (dropPattern && key === 'pattern' && typeof child === 'string') continue;
    slimmed[key] = slimValue({ value: child });
  }
  return slimmed;
}

interface ListedTool {
  inputSchema: unknown;
  execution?: { taskSupport?: string };
}

/**
 * Slims the input schema and drops two fields that restate a spec default: the root `$schema`
 * (draft-07; the schemas use no keyword whose meaning differs from 2020-12, the default when it is
 * absent) and `execution` when it is `{ taskSupport: 'forbidden' }`, the value an absent field means.
 */
export function slimListedTool<T extends ListedTool>({ tool }: { tool: T }): T {
  const { execution, ...rest } = tool;
  const { $schema: _dialect, ...inputSchema } = slimToolListSchema({
    schema: tool.inputSchema as Record<string, unknown>,
  });
  const dropExecution = execution?.taskSupport === 'forbidden' && Object.keys(execution).length === 1;
  return { ...rest, inputSchema, ...(execution && !dropExecution && { execution }) } as T;
}

type RequestHandler = (...params: unknown[]) => unknown;

/**
 * Makes `tools/list` answer with slimmed tools. Wraps the handler the SDK registers when
 * the first tool is added, so call it before any `registerTool`.
 */
export function slimToolListing({ server }: { server: McpServer }): void {
  const protocol = server.server;
  const setRequestHandler = protocol.setRequestHandler.bind(protocol) as (
    schema: unknown,
    handler: RequestHandler,
  ) => void;

  (protocol as unknown as { setRequestHandler: typeof setRequestHandler }).setRequestHandler = (schema, handler) => {
    const method = (schema as { shape?: { method?: { value?: unknown } } }).shape?.method?.value;
    if (method !== 'tools/list') return setRequestHandler(schema, handler);

    return setRequestHandler(schema, async (...params) => {
      const result = (await handler(...params)) as { tools: ListedTool[] };
      return { ...result, tools: result.tools.map((tool) => slimListedTool({ tool })) };
    });
  };
}
