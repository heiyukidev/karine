import { describe, expect, it } from 'vitest'

import { buildTaskImageExportFilename } from '../attachments'

describe('taskImageExport', () => {
  it('builds a synthetic filename from storage id', () => {
    expect(buildTaskImageExportFilename('kg2abc123def456')).toBe('karine-image-kg2abc123def456.jpg')
  })

  it('uses content type when available', () => {
    expect(buildTaskImageExportFilename('kg2abc123def456', { contentType: 'image/png' })).toBe(
      'karine-image-kg2abc123def456.png',
    )
  })

  it('maps charset-suffixed jpeg and unknown types through the filename', () => {
    expect(buildTaskImageExportFilename('kg2abc123def456', { contentType: 'image/jpeg; charset=binary' })).toBe(
      'karine-image-kg2abc123def456.jpg',
    )
    expect(
      buildTaskImageExportFilename('kg2abc123def456', {
        contentType: 'image/unknown',
        url: 'https://cdn.example.com/a/b.png',
      }),
    ).toBe('karine-image-kg2abc123def456.png')
  })

  it('falls back to url extension', () => {
    expect(
      buildTaskImageExportFilename('kg2abc123def456', {
        url: 'https://example.com/file.webp?token=1',
      }),
    ).toBe('karine-image-kg2abc123def456.webp')
    expect(
      buildTaskImageExportFilename('kg2abc123def456', {
        url: 'https://cdn.example.com/a/b.png',
      }),
    ).toBe('karine-image-kg2abc123def456.png')
    expect(
      buildTaskImageExportFilename('kg2abc123def456', {
        url: 'https://cdn.example.com/a/b',
      }),
    ).toBe('karine-image-kg2abc123def456.jpg')
  })

  it('uses the last path segment as short id', () => {
    expect(buildTaskImageExportFilename('folder/abcdefghijklmnop')).toBe('karine-image-abcdefghijklmnop.jpg')
  })
})
