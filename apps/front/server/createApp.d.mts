import type { Server } from 'node:http'

export interface FrontApp {
  listen(port: number): Server
}

export function createApp(options?: { staticRoot?: string }): FrontApp
