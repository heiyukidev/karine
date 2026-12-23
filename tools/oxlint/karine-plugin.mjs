// Project lint rules, loaded by .oxlintrc.json through oxlint's jsPlugins.

const isPublicQueryCall = (node) =>
  node?.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'query'

const isDateNow = (node) =>
  node.callee.type === 'MemberExpression' &&
  node.callee.object.type === 'Identifier' &&
  node.callee.object.name === 'Date' &&
  node.callee.property.type === 'Identifier' &&
  node.callee.property.name === 'now'

const isArglessNewDate = (node) =>
  node.callee.type === 'Identifier' && node.callee.name === 'Date' && node.arguments.length === 0

/** The name a top-level `const name = () => ...` or `function name() {}` binds, if `node` is one. */
const topLevelFunctionName = (node) => {
  if (node.type === 'FunctionDeclaration') return node.id?.name
  if (
    (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') &&
    node.parent?.type === 'VariableDeclarator' &&
    node.parent.id.type === 'Identifier'
  ) {
    return node.parent.id.name
  }
  return undefined
}

/** Handler names passed by reference, as in `query({ handler: listHandler })`. */
const handlerReference = (node) => {
  const options = node.arguments[0]
  if (options?.type !== 'ObjectExpression') return undefined
  const handler = options.properties.find(
    (property) => property.type === 'Property' && property.key.type === 'Identifier' && property.key.name === 'handler',
  )
  return handler?.value.type === 'Identifier' ? handler.value.name : undefined
}

/**
 * A public Convex query that reads the clock is never served from the query cache, so each reconnect of a
 * subscribed client (a hidden tab reconnects about once a minute) runs it again. Take the time as an
 * `asOfMs` argument and read it through `queryAsOfMs` instead.
 */
const noClockInQuery = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow reading the clock inside a public Convex query handler' },
    messages: {
      clock:
        'A query that reads the clock is never served from the query cache. Take an `asOfMs` argument and read it with `queryAsOfMs` instead.',
    },
    schema: [],
  },
  create(context) {
    const handlerNames = new Set()
    // Clock reads inside top-level functions, reported once we know whether a query uses the function as its handler.
    const clockReadsByFunction = new Map()

    const reportOrDeferClockRead = (node) => {
      let enclosingName
      for (let current = node.parent; current; current = current.parent) {
        if (isPublicQueryCall(current)) {
          context.report({ node, messageId: 'clock' })
          return
        }
        enclosingName = topLevelFunctionName(current) ?? enclosingName
      }
      if (enclosingName === undefined) return
      const reads = clockReadsByFunction.get(enclosingName) ?? []
      reads.push(node)
      clockReadsByFunction.set(enclosingName, reads)
    }

    return {
      CallExpression(node) {
        if (isPublicQueryCall(node)) {
          const name = handlerReference(node)
          if (name !== undefined) handlerNames.add(name)
        }
        if (isDateNow(node)) reportOrDeferClockRead(node)
      },
      NewExpression(node) {
        if (isArglessNewDate(node)) reportOrDeferClockRead(node)
      },
      'Program:exit'() {
        for (const name of handlerNames) {
          for (const node of clockReadsByFunction.get(name) ?? []) context.report({ node, messageId: 'clock' })
        }
      },
    }
  },
}

export default {
  meta: { name: 'karine' },
  rules: { 'no-clock-in-query': noClockInQuery },
}
