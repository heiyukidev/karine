<template>
  <div class="max-w-2xl mx-auto px-4 py-6">
    <h1 class="text-3xl font-serif font-normal tracking-tight text-primary mb-1">MCP</h1>
    <p class="text-base md:text-sm leading-relaxed text-secondary mb-6">
      Add this URL; your assistant will ask you to sign in. Connect Cursor or Claude to Karine with one address — no API
      key.
    </p>

    <section class="mb-8">
      <h2 class="text-base font-semibold text-primary mb-3">URL</h2>
      <div class="relative">
        <pre class="bg-hover rounded-lg p-4 pr-24 font-mono text-sm text-secondary overflow-x-auto">{{ mcpUrl }}</pre>
        <button
          class="absolute top-3 right-3 inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-xs font-medium hover:bg-selected"
          type="button"
          @click="copyText(mcpUrl)"
        >
          <Copy :size="14" />
          Copy
        </button>
      </div>
    </section>

    <section>
      <h2 class="text-base font-semibold text-primary mb-3">Connect</h2>
      <div class="flex gap-2 mb-4 border-b pb-1">
        <button
          type="button"
          :class="[
            'px-3 min-h-11 md:min-h-8 text-base md:text-sm font-medium transition-colors border-b-2 -mb-px',
            setupTab === 'claude'
              ? 'border-accent text-primary'
              : 'border-transparent text-secondary hover:text-primary',
          ]"
          @click="setupTab = 'claude'"
        >
          Claude Desktop
        </button>
        <button
          type="button"
          :class="[
            'px-3 min-h-11 md:min-h-8 text-base md:text-sm font-medium transition-colors border-b-2 -mb-px',
            setupTab === 'cursor'
              ? 'border-accent text-primary'
              : 'border-transparent text-secondary hover:text-primary',
          ]"
          @click="setupTab = 'cursor'"
        >
          Cursor
        </button>
      </div>

      <div v-if="setupTab === 'claude'" class="space-y-3">
        <p class="text-base md:text-sm text-secondary">
          Add this to your Claude Desktop config. Claude will ask you to sign in with Karine.
        </p>
        <ul class="text-sm text-tertiary list-disc list-inside space-y-1">
          <li>
            macOS:
            <code class="text-secondary">~/Library/Application Support/Claude/claude_desktop_config.json</code>
          </li>
          <li>
            Windows:
            <code class="text-secondary">%APPDATA%\Claude\claude_desktop_config.json</code>
          </li>
        </ul>
        <div class="relative">
          <pre class="bg-hover rounded-lg p-4 pr-24 font-mono text-sm text-secondary overflow-x-auto">{{
            mcpConfigJson
          }}</pre>
          <button
            class="absolute top-3 right-3 inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-xs font-medium hover:bg-selected"
            type="button"
            @click="copyText(mcpConfigJson)"
          >
            <Copy :size="14" />
            Copy
          </button>
        </div>
      </div>

      <div v-else class="space-y-3">
        <p class="text-base md:text-sm text-secondary">
          Add this to <code class="text-secondary">.cursor/mcp.json</code> in your project root. Cursor will ask you to
          sign in with Karine.
        </p>
        <div class="relative">
          <pre class="bg-hover rounded-lg p-4 pr-24 font-mono text-sm text-secondary overflow-x-auto">{{
            mcpConfigJson
          }}</pre>
          <button
            class="absolute top-3 right-3 inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-xs font-medium hover:bg-selected"
            type="button"
            @click="copyText(mcpConfigJson)"
          >
            <Copy :size="14" />
            Copy
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { Copy } from 'lucide-vue-next'

const MCP_URL = 'https://actions.karine.invalid/mcp'
const setupTab = ref<'claude' | 'cursor'>('claude')
const mcpUrl = MCP_URL

const mcpConfigJson = computed(() =>
  JSON.stringify(
    {
      mcpServers: {
        karine: {
          type: 'streamableHttp',
          url: MCP_URL,
        },
      },
    },
    null,
    2,
  ),
)

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // ignore
  }
}
</script>
