import DefaultTheme from 'vitepress/theme';
import BpmnDiagram from './BpmnDiagram.vue';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('BpmnDiagram', BpmnDiagram);
  },
};
