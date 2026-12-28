<script setup>
// Asks GitHub straight from the browser, so it also tells the truth when every workflow stands still.
// Without a login GitHub answers 60 questions an hour per address; one look needs four.
import { onMounted, ref } from 'vue';
import { healthOf, SOURCES } from '../../../tools/orchestrator/health.mjs';

const REPO = 'UseYourActive/timetable-pilot';
const BUTTON = `https://github.com/${REPO}/actions/workflows/repair.yml`;
const HEADLINE = {
  ok: 'Everything is running', warning: 'Running, with something to watch', stopped: 'Something has stopped',
};
const health = ref(null);
const problem = ref('');
const loading = ref(false);
const at = ref('');

async function look() {
  loading.value = true;
  problem.value = '';
  try {
    const lists = await Promise.all(Object.entries(SOURCES).map(async ([name, path]) => {
      const response = await fetch(`https://api.github.com/repos/${REPO}${path}`, { cache: 'no-store' });
      if (!response.ok) throw new Error([403, 429].includes(response.status) ? 'GitHub allows no more looks from this connection for up to an hour.' : `GitHub answered ${response.status}.`);
      return [name, (await response.json()).workflow_runs];
    }));
    health.value = healthOf(Object.fromEntries(lists), Date.now());
    at.value = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    health.value = null;
    problem.value = error.message;
  } finally {
    loading.value = false;
  }
}
onMounted(look);
</script>

<template>
  <div aria-live="polite">
    <div v-if="health" class="health" :class="health.level">
      <p class="headline">{{ HEADLINE[health.level] }}</p>
      <ul v-if="health.findings.length"><li v-for="f in health.findings" :key="f.id">{{ f.text }}</li></ul>
      <p class="time">Looked at {{ at }}</p>
    </div>
    <p v-else-if="problem"><strong>Could not look:</strong> {{ problem }}</p>
    <p v-else>Asking GitHub…</p>
    <p class="buttons">
      <a class="action" :href="BUTTON">Repair</a>
      <button class="action quiet" type="button" :disabled="loading" @click="look">Look again</button>
    </p>
  </div>
</template>

<style scoped>
.health { border: 1px solid var(--vp-c-divider); border-left-width: 8px; border-radius: 8px; padding: 4px 20px; }
.health.ok { border-left-color: var(--vp-c-green-2); }
.health.warning { border-left-color: var(--vp-c-yellow-2); }
.health.stopped { border-left-color: var(--vp-c-red-2); }
.headline { font-size: 1.4rem; font-weight: 600; }
.time { color: var(--vp-c-text-2); }
.buttons { display: flex; flex-wrap: wrap; gap: 12px; }
.action { min-height: 48px; padding: 10px 24px; border-radius: 8px; font-weight: 600; text-decoration: none; background: var(--vp-c-brand-3); color: var(--vp-c-white); }
.action.quiet { background: var(--vp-c-default-soft); color: var(--vp-c-text-1); }
</style>
