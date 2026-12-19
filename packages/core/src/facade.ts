import { Context, type Fiber } from "cordis";
import { makeContext, freshScope, type Scope } from "./context";
import { ReactorBootError, ReactorInputError, ReactorPluginReturnError, ReactorRenderError, ReactorStageError } from "./errors";
import { assertUniqueNodeUris } from "./snapshot";
import {
  STAGE_ORDER,
  type Cleanup,
  type Diagnostic,
  type Edge,
  type Node,
  type PluginDef,
  type ReactorHost,
  type RunInput,
  type RunOptions,
  type RunResult,
} from "./types";

// cordis exports FiberState as an ambient `const enum` (R-01 numbering); importing it under
// isolatedModules trips TS1209, so the numeric values are mirrored here.
const FIBER_STATE_NAME: Record<number, string> = {
  0: "PENDING",
  1: "LOADING",
  2: "ACTIVE",
  3: "FAILED",
  4: "DISPOSED",
  5: "UNLOADING",
};
const fiberStateName = (state: number): string => FIBER_STATE_NAME[state] ?? `UNKNOWN(${state})`;

const FIBER_PENDING = 0;
const FIBER_ACTIVE = 2;
const FIBER_FAILED = 3;

interface PluginEntry {
  readonly name: string;
  readonly fiber: Fiber;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
}

function describeReturn(value: unknown): string {
  if (typeof value === "object" && value !== null) return Array.isArray(value) ? "an array" : "a plain object";
  return `a ${typeof value} (${String(value)})`;
}

function validateReturned(plugin: string, settled: unknown): unknown {
  if (settled === undefined || settled === null) return undefined;
  if (typeof settled === "function") {
    if (settled.constructor.name === "AsyncFunction") {
      throw new ReactorPluginReturnError(plugin, `plugin "${plugin}" returned a bare async function, which cordis would silently treat as a synchronous teardown; return a Promise (async init) or a plain function (teardown) instead`);
    }
    return settled;
  }
  throw new ReactorPluginReturnError(plugin, `plugin "${plugin}" returned ${describeReturn(settled)}; allowed: undefined, null, a Cleanup function, or a Promise of those`);
}

function wrapPlugin<C>(def: PluginDef<C>, scope: Scope) {
  return {
    name: def.name,
    ...(def.inject === undefined ? {} : { inject: [...def.inject] }),
    async apply(cordisCtx: Context, config: C): Promise<unknown> {
      const view = makeContext(cordisCtx, scope, def.name);
      const returned = def.apply(view, config);
      const settled = isThenable(returned) ? await returned : returned;
      return validateReturned(def.name, settled);
    },
  };
}

export function definePlugin<C = void>(def: PluginDef<C>): PluginDef<C> {
  return def;
}

export function createReactor(): ReactorHost {
  return makeHost(new Context(), freshScope());
}

function makeHost(cordisCtx: Context, scope: Scope): ReactorHost {
  const entries: PluginEntry[] = [];
  return {
    use<C>(plugin: PluginDef<C>, config: C): Cleanup {
      const fiber = cordisCtx.use(wrapPlugin(plugin, scope), config);
      entries.push({ name: plugin.name, fiber });
      return () => fiber.dispose();
    },
    isolate(...keys: string[]): ReactorHost {
      let ctx = cordisCtx;
      for (const key of keys) ctx = ctx.isolate(key);
      return makeHost(ctx, freshScope());
    },
    async boot(): Promise<void> {
      const failures = new Map<string, unknown>();
      for (const entry of entries) {
        await entry.fiber.await().catch((error: unknown) => failures.set(entry.name, error));
      }
      for (const entry of entries) {
        if (entry.fiber.state === FIBER_ACTIVE) continue;
        if (entry.fiber.state === FIBER_FAILED) {
          const error = failures.get(entry.name);
          if (error instanceof ReactorPluginReturnError || error instanceof ReactorBootError) throw error;
          throw new ReactorBootError(`plugin "${entry.name}" failed during activation`, { cause: error });
        }
        throw new ReactorBootError(
          `plugin "${entry.name}" did not reach ACTIVE: fiber state is ${fiberStateName(entry.fiber.state)}`
          + (entry.fiber.state === FIBER_PENDING ? " (missing or circular inject)" : ""),
        );
      }
    },
    async load(name: string): Promise<RunInput> {
      const adapter = scope.inputs.get(name);
      if (adapter === undefined) {
        throw new ReactorInputError(`no input adapter registered as "${name}"`, { adapter: name });
      }
      let input: RunInput;
      try {
        input = await adapter();
      } catch (cause) {
        if (cause instanceof ReactorInputError) throw cause;
        throw new ReactorInputError(`input adapter "${name}" failed`, { cause });
      }
      assertUniqueNodeUris(input.snapshot.nodes, `input adapter "${name}" snapshot`);
      if (input.base !== undefined) assertUniqueNodeUris(input.base.nodes, `input adapter "${name}" base`);
      return input;
    },
    async run(input: RunInput, options?: RunOptions): Promise<RunResult> {
      assertUniqueNodeUris(input.snapshot.nodes, "run input snapshot");
      if (input.base !== undefined) assertUniqueNodeUris(input.base.nodes, "run input base");
      const limit = options?.upTo === undefined ? STAGE_ORDER.length - 1 : STAGE_ORDER.indexOf(options.upTo);
      let nodes: readonly Node[] = input.snapshot.nodes;
      const edges: Edge[] = [];
      const diagnostics: Diagnostic[] = [];
      if (limit >= 0) {
        for (const { plugin, handler } of scope.stage.filter) {
          try {
            nodes = await handler(nodes, input);
          } catch (cause) {
            throw new ReactorStageError("filter", plugin, `filter plugin "${plugin}" failed`, { cause });
          }
        }
        if (options?.upTo === "filter") return { nodes, edges: [], diagnostics: [] };
      }
      if (limit >= 1) {
        for (const { plugin, handler } of scope.stage.extract) {
          try {
            edges.push(...(await handler(nodes, input)));
          } catch (cause) {
            throw new ReactorStageError("extract", plugin, `extract plugin "${plugin}" failed`, { cause });
          }
        }
        if (options?.upTo === "extract") return { nodes, edges, diagnostics: [] };
      }
      if (limit >= 2) {
        for (const { plugin, handler } of scope.stage.analyze) {
          try {
            diagnostics.push(...(await handler({ nodes, edges, input })));
          } catch (cause) {
            diagnostics.push({
              code: "core/analyzer-failed",
              level: "warn",
              at: { uri: `plugin:${plugin}` },
              message: `analyzer plugin "${plugin}" threw: ${cause instanceof Error ? cause.message : String(cause)}`,
            });
          }
        }
      }
      return { nodes, edges, diagnostics };
    },
    render(result: RunResult, format: string): string {
      const renderer = scope.renderers.get(format);
      if (renderer === undefined) {
        throw new ReactorRenderError(format, `no renderer registered for format "${format}"`);
      }
      try {
        return renderer(result);
      } catch (cause) {
        throw new ReactorRenderError(format, `renderer "${format}" threw`, { cause });
      }
    },
    async dispose(): Promise<void> {
      for (const entry of [...entries].reverse()) await entry.fiber.dispose();
    },
  };
}
