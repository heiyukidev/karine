module.exports = function (api) {
  api.cache(true)
  return {
    // Effect reads `import.meta`, which Hermes cannot parse without this transform.
    presets: [['babel-preset-expo', { unstable_transformImportMeta: true }]],
  }
}
