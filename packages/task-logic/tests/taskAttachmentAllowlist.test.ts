import { map } from 'lodash'
import { describe, expect, it } from 'vitest'

import {
  canAttachFile,
  inferAttachmentKind,
  isReadableTextContentType,
  MAX_TASK_ATTACHMENTS,
  normalizeAttachmentContentType,
} from '../attachments'

describe('taskAttachmentAllowlist', () => {
  it('allows image, pdf, and readable text MIME families', () => {
    const allowed = [
      { contentType: 'image/jpeg', kind: 'image' as const },
      { contentType: 'image/heif', kind: 'image' as const },
      { contentType: 'application/pdf', kind: 'file' as const },
      { contentType: 'text/plain', kind: 'file' as const },
      { contentType: 'text/markdown', kind: 'file' as const },
      { contentType: 'text/csv', kind: 'file' as const },
      { contentType: 'application/json', kind: 'file' as const },
    ]
    expect(map(allowed, ({ contentType }) => canAttachFile({ contentType }))).toEqual(
      map(allowed, ({ contentType, kind }) => ({ ok: true, kind, contentType })),
    )
    expect(canAttachFile({ contentType: 'application/zip' })).toEqual({
      ok: false,
      reason: 'content_type_not_allowed',
    })
  })

  it('normalizes jpg alias and infers extensions', () => {
    expect(normalizeAttachmentContentType('image/jpg')).toBe('image/jpeg')
    expect(normalizeAttachmentContentType(undefined, 'notes.pdf')).toBe('application/pdf')
    expect(normalizeAttachmentContentType(undefined, 'readme.md')).toBe('text/markdown')
    expect(normalizeAttachmentContentType(undefined, 'data.csv')).toBe('text/csv')
    expect(normalizeAttachmentContentType(undefined, 'config.json')).toBe('application/json')
    expect(normalizeAttachmentContentType('application/octet-stream', 'notes.md')).toBe('text/markdown')
    expect(normalizeAttachmentContentType(undefined, 'photo.heif')).toBe('image/heif')
  })

  it('infers attachment kinds', () => {
    expect(inferAttachmentKind('image/png')).toBe('image')
    expect(inferAttachmentKind('application/pdf')).toBe('file')
    expect(inferAttachmentKind('text/csv')).toBe('file')
    expect(inferAttachmentKind('application/zip')).toBeNull()
  })

  it('treats any text/* MIME as readable', () => {
    expect(isReadableTextContentType('text/tab-separated-values')).toBe(true)
  })

  it('refuses text types a browser would render or run, whatever their parameters', () => {
    const active = [
      'text/html',
      'TEXT/HTML',
      'text/html; charset=utf-8',
      'text/xml',
      'text/xsl',
      'text/javascript',
      'text/ecmascript',
      'text/css',
    ]
    for (const contentType of active) {
      expect(isReadableTextContentType(contentType), contentType).toBe(false)
      expect(canAttachFile({ contentType, fileName: 'page.html' }), contentType).toEqual({
        ok: false,
        reason: 'content_type_not_allowed',
      })
    }
  })

  it('reads a text type with parameters as its bare type', () => {
    expect(canAttachFile({ contentType: 'text/plain; charset=utf-8' })).toEqual({
      ok: true,
      kind: 'file',
      contentType: 'text/plain',
    })
  })

  it('normalizes jpg alias and infers markdown and heif from file names', () => {
    expect(canAttachFile({ contentType: 'image/jpg' })).toEqual({
      ok: true,
      kind: 'image',
      contentType: 'image/jpeg',
    })
    expect(canAttachFile({ fileName: 'notes.md' })).toEqual({
      ok: true,
      kind: 'file',
      contentType: 'text/markdown',
    })
    expect(canAttachFile({ fileName: 'photo.heif' })).toEqual({
      ok: true,
      kind: 'image',
      contentType: 'image/heif',
    })
  })

  it('rejects a tenth-plus file and files over 10 MiB', () => {
    expect(canAttachFile({ contentType: 'image/jpeg', currentCount: 10 })).toEqual({
      ok: false,
      reason: 'count_exceeded',
    })
    expect(canAttachFile({ contentType: 'image/jpeg', currentCount: 9 })).toEqual({
      ok: true,
      kind: 'image',
      contentType: 'image/jpeg',
    })
    expect(canAttachFile({ contentType: 'application/pdf', byteSize: 10 * 1024 * 1024 + 1 })).toEqual({
      ok: false,
      reason: 'file_too_large',
    })
    expect(canAttachFile({ contentType: 'application/pdf', byteSize: 10 * 1024 * 1024 })).toEqual({
      ok: true,
      kind: 'file',
      contentType: 'application/pdf',
    })
  })

  it('caps a Task at 10 attachments', () => {
    expect(MAX_TASK_ATTACHMENTS).toBe(10)
  })
})
