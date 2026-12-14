import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'src/**/*', 'server.ts', 'vite.config.ts', '*.config.*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
