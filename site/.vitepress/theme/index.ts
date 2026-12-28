import DefaultTheme from 'vitepress/theme';
import BpmnDiagram from './BpmnDiagram.vue';
import HealthCheck from './HealthCheck.vue';
import WaitingTickets from './WaitingTickets.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    // Vue only logs a render error in production, so the build would publish a page that is cut off.
    if (import.meta.env.SSR) app.config.throwUnhandledErrorInProduction = true;
    app.component('BpmnDiagram', BpmnDiagram);
    app.component('HealthCheck', HealthCheck);
    app.component('WaitingTickets', WaitingTickets);
  },
};
