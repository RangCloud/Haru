// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // .expo/: 번들링 때 생기는 임시 파일 — 검사 대상이 아니다
    ignores: ['dist/*', '.expo/*'],
  },
  {
    // config plugin·app.config.js는 앱이 아니라 빌드 시 Node에서 실행된다 (__dirname, require 등 사용)
    files: ['plugins/**/*.js', 'app.config.js'],
    // 따로 설치하지 않은 globals 패키지에 기대지 않도록, 실제로 쓰는 Node 전역만 적는다
    languageOptions: {
      globals: { __dirname: 'readonly', require: 'readonly', module: 'writable', process: 'readonly', console: 'readonly' },
    },
  },
  {
    // SDK 56(eslint-config-expo 56)부터 React Compiler 준비용 규칙이 '오류'로 켜졌다.
    // 하루는 React Compiler를 쓰지 않고, 걸리는 31곳(효과 안 setState, 렌더 중 ref 읽기)은
    // SDK 54에서 정상 동작하던 코드다. 한꺼번에 고치면 대규모 리팩터링이 되므로 우선 '경고'로 두고,
    // React Compiler를 도입할 때 화면별로 정리한다.
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
    },
  },
]);
