import { expect, it, vi } from 'vitest'

it('opening a second tab preserves files written by the first tab', async () => {
  const files = new Map<string, File>()
  const root = {
    removeEntry: vi.fn(async () => files.clear()),
    getDirectoryHandle: async () => ({
      getFileHandle: async (id: string) => ({
        createWritable: async () => {
          let contents: BlobPart
          return {
            write: async (bytes: BlobPart) => {
              contents = bytes
            },
            close: async () => {
              files.set(id, new File([contents], id))
            },
          }
        },
        getFile: async () => {
          const file = files.get(id)
          if (!file) throw new Error('Missing file')
          return file
        },
      }),
    }),
  }
  let sharedLocks = 0
  const locks = {
    request: vi.fn(async (_name, options, callback) => {
      if (options.mode === 'shared') sharedLocks++
      const available = options.mode === 'shared' || sharedLocks === 0
      return callback(available ? {} : null)
    }),
  }
  vi.stubGlobal('navigator', {
    locks,
    storage: { getDirectory: async () => root },
  })
  try {
    const firstTab = await import('@/utils/opfsStorage')
    const writer = await firstTab.createTransferFile('file-id')
    await writer.write('saved bytes')
    await writer.close()
    vi.resetModules()
    const secondTab = await import('@/utils/opfsStorage')
    await secondTab.prepareTransferStorage()
    expect(root.removeEntry).toHaveBeenCalledOnce()
    expect(await (await firstTab.getTransferFile('file-id')).text()).toBe(
      'saved bytes',
    )
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
})
