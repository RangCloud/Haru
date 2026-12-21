/**
 * withHaruAndroid — Android 네이티브 설정 플러그인
 *
 * 왜 필요한가:
 *   예전에는 frontend/android/ 폴더를 저장소에 두고 직접 고쳐 썼다(bare 방식).
 *   Expo SDK 57부터 prebuild가 android/ 폴더를 지우고 새로 만들기 때문에,
 *   직접 고친 내용이 빌드마다 사라진다. 그래서 그 수정들을 이 플러그인으로 옮겨
 *   prebuild 때마다 자동으로 다시 넣는다(CNG 방식).
 *
 * 이 플러그인이 넣는 것 (2026-12 기준 android/에서 직접 고쳐 쓰던 내용 전부):
 *   1. 홈 화면 위젯 — Kotlin 소스 3개 + 레이아웃·배경·위젯 정보 XML 복사, 매니페스트에 receiver 등록
 *   2. 위젯 데이터 모듈 — MainApplication에 WidgetDataPackage 등록 (JS: NativeModules.HaruWidgetData)
 *   3. Google 로그인 복귀 스킴 — com.rangcloud.haru:/oauth2redirect/google 을 앱이 받도록 intent-filter에 추가
 *      (없으면 계정 선택 뒤 브라우저에서 앱으로 돌아오지 못한다)
 *   4. 세로 화면 기능을 '선택'으로 — screenOrientation="portrait" 때문에 Android가 붙이는
 *      '세로 화면 필수' 조건을 풀어, 일부 크롬북·태블릿에서도 Play 설치가 가능하게 한다 (1.0.1(27) Play 경고 대응)
 *
 * 원본 파일 위치: plugins/android-widget/ (java/, res/)
 */

const {
  AndroidConfig,
  withAndroidManifest,
  withMainApplication,
  withDangerousMod,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PACKAGE_PATH = path.join('com', 'rangcloud', 'haru');
const GOOGLE_REDIRECT_SCHEME = 'com.rangcloud.haru';
const SOURCE_ROOT = path.join(__dirname, 'android-widget');

// ── 1) 파일 복사 ─────────────────────────────────────────────────
// plugins/android-widget/ 아래 구조를 그대로 android/app/src/main/ 아래로 복사한다.
//   java/**  → java/com/rangcloud/haru/**
//   res/**   → res/**
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

function withWidgetFiles(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const mainDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main');
      copyDir(path.join(SOURCE_ROOT, 'java'), path.join(mainDir, 'java', PACKAGE_PATH));
      copyDir(path.join(SOURCE_ROOT, 'res'), path.join(mainDir, 'res'));
      return cfg;
    },
  ]);
}

// ── 2~4) 매니페스트 수정 ─────────────────────────────────────────
function withHaruManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    // 4) 세로 화면 기능 = 선택. 이미 있으면 중복으로 넣지 않는다.
    manifest['uses-feature'] = manifest['uses-feature'] || [];
    const hasPortrait = manifest['uses-feature'].some(
      (f) => f.$['android:name'] === 'android.hardware.screen.portrait'
    );
    if (!hasPortrait) {
      manifest['uses-feature'].push({
        $: { 'android:name': 'android.hardware.screen.portrait', 'android:required': 'false' },
      });
    }

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);

    // 3) Google 로그인 복귀 스킴 — 앱 스킴(haru)이 들어 있는 intent-filter에 함께 넣는다.
    //    예전 android/ 폴더와 같은 위치에 두어, 동작이 바뀌지 않게 한다.
    const schemeFilter = (activity['intent-filter'] || []).find((f) =>
      (f.data || []).some((d) => d.$['android:scheme'] === cfg.scheme)
    );
    if (!schemeFilter) {
      throw new Error('[withHaruAndroid] 앱 스킴 intent-filter를 찾지 못했다 — Google 로그인 복귀 스킴을 넣을 수 없음');
    }
    const hasGoogle = schemeFilter.data.some((d) => d.$['android:scheme'] === GOOGLE_REDIRECT_SCHEME);
    if (!hasGoogle) schemeFilter.data.push({ $: { 'android:scheme': GOOGLE_REDIRECT_SCHEME } });

    // 1) 위젯 receiver 등록
    app.receiver = app.receiver || [];
    const hasWidget = app.receiver.some((r) => r.$['android:name'] === '.widget.HaruWidget');
    if (!hasWidget) {
      app.receiver.push({
        $: { 'android:name': '.widget.HaruWidget', 'android:exported': 'true' },
        'intent-filter': [
          { action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.appwidget.provider',
              'android:resource': '@xml/haru_widget_info',
            },
          },
        ],
      });
    }
    return cfg;
  });
}

// ── 2) MainApplication에 위젯 데이터 모듈 등록 ──────────────────
// 자동 연결(autolink)되지 않는 앱 내부 모듈이라 직접 add() 해야 한다.
// RN 템플릿의 "PackageList(this).packages.apply {" 바로 뒤에 한 줄을 넣는다.
function withWidgetPackage(config) {
  return withMainApplication(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (!src.includes('add(WidgetDataPackage())')) {
      const anchor = /PackageList\(this\)\.packages\.apply\s*\{/;
      if (!anchor.test(src)) {
        // 템플릿이 바뀌어 넣을 자리를 못 찾으면, 조용히 넘어가지 말고 빌드를 멈춘다.
        // (그냥 넘어가면 위젯이 말없이 동작하지 않는 앱이 출시된다)
        throw new Error('[withHaruAndroid] MainApplication에서 PackageList 위치를 찾지 못했다 — 템플릿 변경 확인 필요');
      }
      src = src.replace(
        anchor,
        (m) => `${m}\n              // 위젯 데이터를 SharedPreferences에 기록하는 네이티브 모듈 등록 (withHaruAndroid)\n              add(WidgetDataPackage())`
      );
      cfg.modResults.contents = src;
    }
    return cfg;
  });
}

module.exports = function withHaruAndroid(config) {
  config = withWidgetFiles(config);
  config = withHaruManifest(config);
  config = withWidgetPackage(config);
  return config;
};
