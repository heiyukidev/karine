/// <reference types="@raycast/api">

/* 🚧 🚧 🚧
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 * 🚧 🚧 🚧 */

/* eslint-disable @typescript-eslint/ban-types */

type ExtensionPreferences = {
  /** MCP URL - Optional MCP base URL (set your own endpoint) */
  mcpUrl: string
  /** Clerk OAuth Client ID - Optional. Overrides Dynamic Client Registration for local Clerk. */
  clerkOAuthClientId: string
}

/** Preferences accessible in all the extension's commands */
declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Preferences accessible in the `create-task` command */
  export type CreateTask = ExtensionPreferences & {}
  /** Preferences accessible in the `create-task-form` command */
  export type CreateTaskForm = ExtensionPreferences & {}
}

declare namespace Arguments {
  /** Arguments passed to the `create-task` command */
  export type CreateTask = {
    /** Task title */
    title: string
  }
  /** Arguments passed to the `create-task-form` command */
  export type CreateTaskForm = {}
}
