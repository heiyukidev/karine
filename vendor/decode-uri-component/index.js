'use strict'
// Vendored: decode-uri-component 0.5.1's linear-time decoder (MIT, Sam Verschueren), as CommonJS
// for query-string 7 (fixes GHSA-vcc3-ghjq-m6fr, GHSA-qr28-fpjm-wq7f), keeping 0.2.x's '+' to space. Delete once nothing needs query-string 7.
// Matches one or more consecutive percent-encoded bytes (e.g. `%C3%A5`).
const token = '%[a-f0-9]{2}'
const multiMatcher = new RegExp(`(${token})+`, 'gi')

const hexPair = /^[a-f\d]{2}$/i

// Read a `%XX` sequence at `position`, returning the byte value and where to continue scanning.
function parsePercentByte(input, position) {
  if (input.codePointAt(position) !== 37 || position + 3 > input.length) {
    return
  }

  const digits = input.slice(position + 1, position + 3)

  if (!hexPair.test(digits)) {
    return
  }

  return { byte: Number.parseInt(digits, 16), next: position + 3 }
}

/**
 * Return how many bytes a UTF-8 code point needs based on its lead byte.
 * Returns 0 for continuation bytes and other invalid lead bytes.
 */
function utf8SequenceLength(byte) {
  if (byte <= 0x7f) {
    return 1
  }

  // Start at 0xC2 to exclude overlong 2-byte encodings (0xC0/0xC1).
  if (byte >= 0xc2 && byte <= 0xdf) {
    return 2
  }

  if (byte >= 0xe0 && byte <= 0xef) {
    return 3
  }

  if (byte >= 0xf0 && byte <= 0xf4) {
    return 4
  }

  return 0
}

function isContinuationByte(byte) {
  return byte >= 0x80 && byte <= 0xbf
}

/**
 * Decode as much of `input` as possible without throwing.
 *Scans left-to-right in O(n), decoding valid UTF-8 runs and leaving the rest literal.
 */
function decode(input) {
  try {
    return decodeURIComponent(input)
  } catch (_) {
    let output = ''
    let position = 0

    while (position < input.length) {
      if (input.codePointAt(position) !== 37) {
        output += input.charAt(position)
        position++
        continue
      }

      const firstByte = parsePercentByte(input, position)

      // `%` not followed by two hex digits (e.g. `%` or `%G`).
      if (!firstByte) {
        output += input.charAt(position)
        position++
        continue
      }

      const sequenceLength = utf8SequenceLength(firstByte.byte)

      // Continuation byte or invalid lead byte — emit one `%XX` literally.
      if (sequenceLength === 0) {
        const pair = input.slice(position, position + 6)

        // UTF-16 BOM byte pairs become two replacement characters.
        if (pair === '%FE%FF' || pair === '%FF%FE') {
          output += '\uFFFD\uFFFD'
          position += 6
          continue
        }

        output += input.slice(position, position + 3)
        position += 3
        continue
      }

      let end = firstByte.next
      let validSequence = true

      for (let index = 1; index < sequenceLength; index++) {
        const nextByte = parsePercentByte(input, end)

        if (!nextByte || !isContinuationByte(nextByte.byte)) {
          validSequence = false
          break
        }

        end = nextByte.next
      }

      if (validSequence) {
        const encodedSequence = input.slice(position, end)

        try {
          output += decodeURIComponent(encodedSequence)
          position = end
          continue
        } catch (_) {
          // Invalid UTF-8 despite correct structure — emit the first byte literally.
        }
      }

      // Missing continuation bytes or decode failure — emit the first byte literally.
      const literal = input.slice(position, position + 3)

      // A truncated `%C2` becomes a replacement character.
      output += literal === '%C2' ? '\uFFFD' : literal
      position += 3
    }

    return output
  }
}

function customDecodeURIComponent(input) {
  // Decode each percent-encoded run in place in a single pass. Decoded output is never rescanned.
  return input.replace(multiMatcher, (run) => decode(run))
}

module.exports = function (encodedURI) {
  if (typeof encodedURI !== 'string') {
    throw new TypeError('Expected `encodedURI` to be of type `string`, got `' + typeof encodedURI + '`')
  }

  encodedURI = encodedURI.replace(/\+/g, ' ')

  try {
    // Try the built in decoder first
    return decodeURIComponent(encodedURI)
  } catch (_) {
    // Fallback to a linear-time decoder
    return customDecodeURIComponent(encodedURI)
  }
}
