import DefaultTheme from 'vitepress/theme';
import BpmnDiagram from './BpmnDiagram.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('BpmnDiagram', BpmnDiagram);
  },
};
