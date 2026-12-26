<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({ src: { type: String, required: true } });
const files = import.meta.glob('../../../docs/process/*.bpmn', { query: '?raw', import: 'default' });
const box = ref();
let viewer;

onMounted(async () => {
  const { default: Viewer } = await import('bpmn-js/lib/NavigatedViewer');
  await import('bpmn-js/dist/assets/diagram-js.css');
  viewer = new Viewer({ container: box.value });
  await viewer.importXML(await files[`../../../docs/process/${props.src}`]());
  const canvas = viewer.get('canvas');
  const { inner } = canvas.viewbox();
  const margin = 30; // labels reach beyond the shapes
  // As high as the diagram needs at this width
  box.value.style.height = `${Math.round((box.value.clientWidth * (inner.height + 2 * margin)) / (inner.width + 2 * margin)) + 40}px`;
  canvas.resized();
  canvas.viewbox({ x: inner.x - margin, y: inner.y - margin, width: inner.width + 2 * margin, height: inner.height + 2 * margin });
});
onBeforeUnmount(() => viewer?.destroy());
</script>

<template><div ref="box" class="bpmn" /></template>

<style>
.bpmn { height: 200px; background: #fff; border: 1px solid var(--vp-c-divider); border-radius: 8px; }
</style>
