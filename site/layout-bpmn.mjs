// Computes the positions of docs/process/*.bpmn, so agents edit only the process itself.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { layoutProcess } from 'bpmn-auto-layout';

/** The default label place under a gateway collides with the line that leaves it downwards. */
function labelsAboveGateways(xml) {
  return xml.replace(
    /(<bpmndi:BPMNShape [^>]*isMarkerVisible="true"[^>]*>\s*<dc:Bounds x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="[\d.]+" ?\/>)(?:\s*<bpmndi:BPMNLabel>[\s\S]*?<\/bpmndi:BPMNLabel>)?/g,
    (_, shape, x, y, width) =>
      `${shape}<bpmndi:BPMNLabel><dc:Bounds x="${Number(x) + width / 2 - 45}" y="${y - 22}" width="90" height="14" /></bpmndi:BPMNLabel>`,
  );
}

const dir = '../docs/process/';
for (const file of readdirSync(dir).filter((f) => f.endsWith('.bpmn'))) {
  writeFileSync(dir + file, labelsAboveGateways(await layoutProcess(readFileSync(dir + file, 'utf8'))));
}
