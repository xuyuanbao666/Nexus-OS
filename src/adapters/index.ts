import { isTauri } from '@tauri-apps/api/core'
import { Browser } from './browser'
import { Native } from './native'
import type { WorkspaceAPI } from './api'
export const host = isTauri() ? new Native() : undefined
export const api: WorkspaceAPI = host ?? new Browser()
