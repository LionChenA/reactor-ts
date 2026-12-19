import { type Context } from "cordis";
import { ReactorBootError } from "./errors";
import type {
  AnalyzeFn,
  Cleanup,
  ExtractFn,
  FilterFn,
  InputAdapterFn,
  InputAdapterRegistry,
  ReactorContext,
  RendererFn,
  RendererRegistry,
  Services,
  StageRegistry,
} from "./types";

export interface RegisteredHandler<H> {
  readonly plugin: string;
  readonly handler: H;
}

export interface Scope {
  readonly provided: Set<string>;
  readonly inputs: Map<string, InputAdapterFn>;
  readonly stage: {
    readonly filter: RegisteredHandler<FilterFn>[];
    readonly extract: RegisteredHandler<ExtractFn>[];
    readonly analyze: RegisteredHandler<AnalyzeFn>[];
  };
  readonly renderers: Map<string, RendererFn>;
}

export function freshScope(): Scope {
  return {
    provided: new Set(),
    inputs: new Map(),
    stage: { filter: [], extract: [], analyze: [] },
    renderers: new Map(),
  };
}

function makeProvide(cordisCtx: Context, scope: Scope) {
  return <K extends string & keyof Services>(name: K, service: Services[K]): void => {
    if (scope.provided.has(name)) {
      throw new ReactorBootError(`duplicate provide of service "${name}" in the same scope`);
    }
    scope.provided.add(name);
    cordisCtx.effect(() => () => scope.provided.delete(name));
    cordisCtx.provide(name, service);
  };
}

function makeEffect(cordisCtx: Context) {
  return (fn: () => void | Cleanup): void => {
    cordisCtx.effect(() => {
      const cleanup = fn();
      return () => {
        if (typeof cleanup === "function") return cleanup();
      };
    });
  };
}

// Plugin-level ctx.isolate() isolates services only: no run()/load() ever iterates its scope, so
// input/stage/renderer registrations would be silently orphaned — fail fast instead (S-01 §5).
function makeFailFastStage(pluginName: string): StageRegistry {
  const refuse = (kind: string): never => {
    throw new ReactorBootError(
      `plugin "${pluginName}" cannot register a ${kind} hook on ctx.isolate(): isolated plugin contexts isolate services only, so the hook would never run; register it on the parent ctx, or use host.isolate() for a separate runnable pipeline`,
    );
  };
  return { filter: () => refuse("filter"), extract: () => refuse("extract"), analyze: () => refuse("analyze") };
}

function makeFailFastInput(pluginName: string): InputAdapterRegistry {
  return {
    register(name: string): Cleanup {
      throw new ReactorBootError(
        `plugin "${pluginName}" cannot register input adapter "${name}" on ctx.isolate(): isolated plugin contexts isolate services only, so the adapter would never run; register it on the parent ctx, or use host.isolate() for a separate runnable pipeline`,
      );
    },
  };
}

function makeFailFastRenderer(pluginName: string): RendererRegistry {
  return {
    register(format: string): Cleanup {
      throw new ReactorBootError(
        `plugin "${pluginName}" cannot register renderer "${format}" on ctx.isolate(): isolated plugin contexts isolate services only, so the renderer would never run; register it on the parent ctx, or use host.isolate() for a separate runnable pipeline`,
      );
    },
  };
}

function makeIsolate(cordisCtx: Context, pluginName: string) {
  return (...keys: string[]): ReactorContext => {
    let ctx = cordisCtx;
    for (const key of keys) ctx = ctx.isolate(key);
    return makeContext(ctx, freshScope(), pluginName, true);
  };
}

function makeStageRegistry(cordisCtx: Context, scope: Scope, pluginName: string): StageRegistry {
  const register = <H>(list: RegisteredHandler<H>[], handler: H): Cleanup => {
    const entry: RegisteredHandler<H> = { plugin: pluginName, handler };
    list.push(entry);
    const dispose = cordisCtx.effect(() => () => {
      const index = list.lastIndexOf(entry);
      if (index >= 0) list.splice(index, 1);
    });
    return () => dispose();
  };
  return {
    filter: (handler) => register(scope.stage.filter, handler),
    extract: (handler) => register(scope.stage.extract, handler),
    analyze: (handler) => register(scope.stage.analyze, handler),
  };
}

function makeInputRegistry(cordisCtx: Context, scope: Scope): InputAdapterRegistry {
  return {
    register(name: string, fn: InputAdapterFn): Cleanup {
      if (scope.inputs.has(name)) {
        throw new ReactorBootError(`duplicate input adapter registration "${name}" in the same scope`);
      }
      scope.inputs.set(name, fn);
      const dispose = cordisCtx.effect(() => () => {
        if (scope.inputs.get(name) === fn) scope.inputs.delete(name);
      });
      return () => dispose();
    },
  };
}

function makeRendererRegistry(cordisCtx: Context, scope: Scope): RendererRegistry {
  return {
    register(format: string, fn: RendererFn): Cleanup {
      scope.renderers.set(format, fn);
      const dispose = cordisCtx.effect(() => () => {
        if (scope.renderers.get(format) === fn) scope.renderers.delete(format);
      });
      return () => dispose();
    },
  };
}

export function makeContext(cordisCtx: Context, scope: Scope, pluginName: string, isolated = false): ReactorContext {
  const input = isolated ? makeFailFastInput(pluginName) : makeInputRegistry(cordisCtx, scope);
  const stage = isolated ? makeFailFastStage(pluginName) : makeStageRegistry(cordisCtx, scope, pluginName);
  const renderer = isolated ? makeFailFastRenderer(pluginName) : makeRendererRegistry(cordisCtx, scope);
  // Boundary adapter: cordis Context is an untyped service proxy, so service reads are forwarded
  // dynamically and the whole view is typed as ReactorContext exactly here (S-01 facade seam).
  return new Proxy({} as ReactorContext, {
    get(_target, prop) {
      if (prop === "provide") return makeProvide(cordisCtx, scope);
      if (prop === "effect") return makeEffect(cordisCtx);
      if (prop === "isolate") return makeIsolate(cordisCtx, pluginName);
      if (prop === "input") return input;
      if (prop === "stage") return stage;
      if (prop === "renderer") return renderer;
      return Reflect.get(cordisCtx, prop, cordisCtx);
    },
  });
}
