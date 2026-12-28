import DefaultTheme from 'vitepress/theme';
import BpmnDiagram from './BpmnDiagram.vue';
import WaitingTickets from './WaitingTickets.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('BpmnDiagram', BpmnDiagram);
    app.component('WaitingTickets', WaitingTickets);
  },
};
