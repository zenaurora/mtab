import type { MTabConfig, ReadLaterItem, Settings } from '../types'
import { decodeReadLaterItems } from '../readLater/model'
import { parseImportedConfig } from './importConfig'

export function createBackup(config: MTabConfig, readLater: ReadLaterItem[]): MTabConfig {
  return {
    ...config,
    schemaVersion: 1,
    settings: { ...config.settings, wallpaperUrl: '', wallpaperColor: '', wallpaperHistory: [] },
    readLater,
  }
}

/** Validate the whole file before either store is changed. Legacy files omit readLater. */
export function parseBackup(input: unknown, current: Settings) {
  const settings = parseImportedConfig(input, current)
  const raw = input as Record<string, unknown>
  const readLater = raw.readLater === undefined ? undefined : decodeReadLaterItems(raw.readLater)
  if (raw.readLater !== undefined && !readLater) {
    throw new Error('Invalid Read Later list in backup.')
  }
  return { settings, readLater }
}

export async function restoreBackup(
  input: unknown,
  settings: { data: Settings; importConfig: (value: unknown) => void; save: () => Promise<void> },
  readLater: { importItems: (value: unknown) => Promise<{ added: number; skipped: number }> },
) {
  const backup = parseBackup(input, settings.data)
  // Imports are additive and safe to retry if either storage operation fails.
  const result = backup.readLater
    ? await readLater.importItems(backup.readLater)
    : { added: 0, skipped: 0 }
  settings.importConfig({ settings: backup.settings })
  await settings.save()
  return { ...result, hasReadLater: backup.readLater !== undefined }
}
