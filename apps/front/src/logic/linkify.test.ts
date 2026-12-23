import { describe, expect, it } from 'vitest'
import { escapeHtml, linkify } from './linkify'

describe('escapeHtml', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(escapeHtml('" onclick="alert(1)"')).toBe('&quot; onclick=&quot;alert(1)&quot;')
  })
})

describe('linkify', () => {
  it('wraps http and https URLs in anchor tags', () => {
    expect(linkify('see https://example.com/path')).toBe(
      'see <a href="https://example.com/path" target="_blank" rel="noopener noreferrer">https://example.com/path</a>',
    )
    expect(linkify('see http://example.com')).toBe(
      'see <a href="http://example.com" target="_blank" rel="noopener noreferrer">http://example.com</a>',
    )
  })

  it('leaves trailing punctuation outside the link', () => {
    expect(linkify('visit https://example.com.')).toBe(
      'visit <a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>.',
    )
    expect(linkify('(https://example.com)')).toBe(
      '(<a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>)',
    )
  })

  it('does not linkify javascript or other protocols', () => {
    expect(linkify('javascript:alert(1)')).toBe('javascript:alert(1)')
    expect(linkify('ftp://example.com')).toBe('ftp://example.com')
  })

  it('escapes HTML before linkifying', () => {
    expect(linkify('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;')
    expect(linkify('"><script>alert(1)</script>')).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('does not treat escaped markup as link HTML', () => {
    expect(linkify('https://example.com<script>alert(1)</script>')).toBe(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>&lt;script&gt;alert(1)&lt;/script&gt;',
    )
  })

  it('does not linkify URLs with quotes in the source text', () => {
    expect(linkify('https://example.com" onclick="alert(1)')).toBe(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>&quot; onclick=&quot;alert(1)',
    )
  })

  it('preserves plain text without URLs', () => {
    expect(linkify('no links here')).toBe('no links here')
    expect(linkify('')).toBe('')
  })
})
