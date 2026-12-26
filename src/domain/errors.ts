import { z } from 'zod'
export const code = z.enum([
  'OCCUPIED',
  'CHANGED',
  'SCOPE',
  'STALE_TICKET',
  'UNDO_CONFLICT',
  'INTERRUPTED',
  'CANCELLED',
  'PROVIDER',
  'IO',
])
export type ErrorCode = z.infer<typeof code>
const errorPayload = z.strictObject({ code, message: z.string(), path: z.string().optional() })

export class WorkspaceError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly path?: string,
  ) {
    super(message)
    this.name = 'WorkspaceError'
  }
  static from(value: unknown) {
    if (value instanceof WorkspaceError) return value
    const result = errorPayload.safeParse(value)
    if (result.success) {
      const data = result.data
      return new WorkspaceError(data.code, data.message, data.path)
    }
    return new WorkspaceError('IO', value instanceof Error ? value.message : String(value))
  }
}
