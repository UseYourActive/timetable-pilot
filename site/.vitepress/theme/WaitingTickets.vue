<script setup>
// The newest reasons of the orchestrator (tools/orchestrator/waiting.mjs), loaded by the browser, because the page
// itself is built only once a day. Until they arrive, or when they cannot be read, the slot shows the state of the build.
import { computed, onMounted, onUnmounted, ref } from 'vue';

const props = defineProps({ src: { type: String, required: true } });
const FRESH_MINUTES = 30;
const record = ref(null);
const now = ref(Date.now());
let timer;

onMounted(async () => {
  timer = setInterval(() => { now.value = Date.now(); }, 60_000);
  try {
    const response = await fetch(props.src, { cache: 'no-store' });
    if (response.ok) record.value = await response.json();
  } catch {
    // the state of the build stays
  }
});
onUnmounted(() => clearInterval(timer));

const age = (ms) => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} d`;
};
const old = computed(() => record.value && now.value - Date.parse(record.value.at) > FRESH_MINUTES * 60_000);
const url = (n) => `https://github.com/UseYourActive/timetable-pilot/issues/${n}`;
</script>

<template>
  <div v-if="record">
    <div v-if="old" class="warning custom-block">
      <p class="custom-block-title">This is {{ age(now - Date.parse(record.at)) }} old</p>
      <p>The orchestrator decides at least every 15 minutes while the pulse runs, so the pulse or the orchestrator has stopped.</p>
    </div>
    <div v-if="record.limit" class="warning custom-block">
      <p class="custom-block-title">The agents wait for the plan</p>
      <p>{{ record.limit.text }}</p>
    </div>
    <p><em>Decided at {{ record.at.slice(0, 16).replace('T', ' ') }} UTC.</em></p>
    <p v-if="!record.tickets.length"><em>No open ticket.</em></p>
    <table v-else>
      <thead><tr><th>Ticket</th><th>Why</th><th>For</th></tr></thead>
      <tbody>
        <tr v-for="t in record.tickets" :key="t.issue">
          <td><a :href="url(t.issue)">#{{ t.issue }}</a> {{ t.title }}</td>
          <td>{{ t.reason }}<template v-if="t.also.length"> (also: {{ t.also.join('; ') }})</template></td>
          <td>{{ age(now - Date.parse(t.since)) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <slot v-else />
</template>
