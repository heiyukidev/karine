'use strict'
// metro 0.83 calls image-size 1.x as `imageSize(filePathOrBuffer)`, synchronously.
// image-size 2.x (which fixes the HEIF, JXL and ICNS infinite loops) takes bytes only,
// so this reads a path itself and hands the bytes over. Delete once metro moves to image-size 2.
const fs = require('fs')
const v2 = require('image-size-2')

function sizeOf(input) {
  const bytes = typeof input === 'string' ? fs.readFileSync(input) : input
  return v2.imageSize(bytes)
}

module.exports = sizeOf
module.exports.default = sizeOf
module.exports.imageSize = sizeOf
module.exports.types = v2.types
