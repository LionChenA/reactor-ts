import type { StageName } from "./types";

export interface ReactorInputErrorOptions {
  readonly adapter?: string;
  readonly uri?: string;
  readonly cause?: unknown;
}

export class ReactorInputError extends Error {
  readonly adapter?: string;
  readonly uri?: string;

  constructor(message: string, options: ReactorInputErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "ReactorInputError";
    if (options.adapter !== undefined) this.adapter = options.adapter;
    if (options.uri !== undefined) this.uri = options.uri;
  }
}

export class ReactorBootError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ReactorBootError";
  }
}

export class ReactorPluginReturnError extends Error {
  readonly plugin: string;

  constructor(plugin: string, message: string) {
    super(message);
    this.name = "ReactorPluginReturnError";
    this.plugin = plugin;
  }
}

export class ReactorStageError extends Error {
  readonly stage: StageName;
  readonly plugin: string;

  constructor(stage: StageName, plugin: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ReactorStageError";
    this.stage = stage;
    this.plugin = plugin;
  }
}

export class ReactorRenderError extends Error {
  readonly format: string;

  constructor(format: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ReactorRenderError";
    this.format = format;
  }
}
