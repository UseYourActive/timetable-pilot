---
aside: false
---

# Planning process

How a semester's timetable is made, from perfokarta data to publication. Source: [`planning.bpmn`](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/process/planning.bpmn) (BPMN 2.0, opens in Camunda Modeler or bpmn.io).

<BpmnDiagram src="planning.bpmn" />

1. **Import:** staff upload the teaching load ("perfokarta"): who teaches what, to which groups, for how many hours. The import names data that is missing or strange.
2. **Rules and weights:** some rules must hold, others are wishes with a weight. They are listed in the [specification](../spec.md#planning-rules).
3. **Generate:** the solver looks for the best timetable within a time limit.
4. **Review:** staff see every broken rule with examples. If the result is not good enough, they change data or weights, or move and pin classes, and generate again.
5. **Publish:** the timetable becomes visible for everybody and replaces the older one of the same data.
6. **Export:** it is available as HTML and, later, as a calendar.
