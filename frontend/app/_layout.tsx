import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { type ErrorBoundaryProps, Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { LogBox, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import "react-native-reanimated";

import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAuthStore } from "@/src/store/authStore";
import { useSettingsStore } from "@/src/store/settingsStore";
import { useThemeStore } from "@/src/store/themeStore";

// ── 스플래시(시작 화면) 직접 관리 ─────────────────────────────────
// 배경: App Store 1.0.1(32) 심사(iOS·iPadOS 27.2)에서 "앱이 스플래시에서 멈춰 들어갈 수 없다"로 반려됐다.
// 이전에는 expo-router가 첫 화면을 그리면 스플래시를 자동으로 닫았기 때문에,
// 첫 화면이 그려지기 전에 무언가 멈추거나 오류가 나면 아무 안내 없이 스플래시에 갇혔다.
// 그래서 아래 세 겹으로 "어떤 경우에도 스플래시가 닫히도록" 보장한다.
//   1) 세션 복원이 끝나면(isLoaded) 바로 닫는다 — 정상 경로
//   2) 그래도 SPLASH_MAX_MS가 지나면 무조건 닫는다 — 화면이 멈춘 경우의 안전장치
//   3) 첫 화면에서 오류가 나면 아래 ErrorBoundary가 닫고 "다시 시도" 화면을 보여 준다
//
// 문서 권고대로 컴포넌트 밖(모듈 최상단)에서, 기다리지 않고 호출한다.
// 컴포넌트 안에서 부르면 이미 스플래시가 닫힌 뒤라 늦을 수 있다.
SplashScreen.preventAutoHideAsync().catch(() => {
  // 이미 닫혔거나 지원하지 않는 환경(웹 등) — 무시해도 동작에 문제없다
});

// 세션 복원 시간 제한(authStore, 3초)보다 넉넉히 길게 잡아,
// 정상 경로(1)가 먼저 닫고 이 타이머는 정말 멈췄을 때만 쓰이게 한다.
const SPLASH_MAX_MS = 6000;

let splashHidden = false;

/** 스플래시를 한 번만 닫는다. 여러 곳(정상 경로·타이머·오류 화면)에서 불러도 안전하다. */
function hideSplashOnce(): void {
  if (splashHidden) return;
  splashHidden = true;
  SplashScreen.hideAsync().catch(() => {
    // 이미 닫힌 경우 등 — 무시
  });
}

// 안전장치(2): React 화면이 끝내 그려지지 않더라도 JS가 살아 있으면 이 타이머는 돈다.
setTimeout(hideSplashOnce, SPLASH_MAX_MS);

// 웹 환경에서는 LogBox(네이티브 디버그 오버레이)가 초기화에 실패해 앱 전체가 crash됨
if (Platform.OS === "web") {
  LogBox.ignoreAllLogs();
}

// 시작 화면은 "앱을 새로 켰을 때 한 번"만 적용한다.
// 컴포넌트 상태가 아니라 모듈 변수로 두어, 화면이 다시 그려져도 두 번 이동하지 않게 한다.
let startTabApplied = false;

export const unstable_settings = {
  anchor: "(tabs)",
};

/**
 * 안전장치(3): 루트 오류 화면
 *
 * expo-router는 라우트 파일이 ErrorBoundary를 내보내면, 그 아래 화면에서 난 렌더링 오류를 여기서 받는다.
 * 출시 빌드에서는 빨간 오류 화면이 뜨지 않으므로, 이게 없으면 오류가 나도 사용자는
 * 스플래시나 빈 화면만 보게 된다. 스플래시를 닫고, 무슨 일인지와 다시 시도할 방법을 보여 준다.
 *
 * ThemeProvider 바깥에서 그려질 수 있으므로 테마 색은 useColorScheme(테마 스토어)으로 직접 가져온다.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const scheme = useColorScheme();
  const colors = Colors[scheme];

  useEffect(() => {
    hideSplashOnce();
  }, []);

  return (
    <View style={[styles.errorWrap, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.errorTitle, { color: colors.text }]}>
        화면을 여는 중 문제가 생겼어요
      </Text>
      <Text style={[styles.errorBody, { color: colors.subtext }]}>
        잠시 후 다시 시도해 주세요. 문제가 계속되면 앱을 완전히 종료한 뒤 다시 열어 주세요.
      </Text>
      {/* 원인 파악용 — 사용자가 문의할 때 이 문구를 알려 주면 된다 */}
      <Text style={[styles.errorDetail, { color: colors.subtext }]} numberOfLines={3}>
        {error.message}
      </Text>
      <Pressable
        onPress={() => {
          void retry();
        }}
        accessibilityRole="button"
        accessibilityLabel="다시 시도"
        style={({ pressed }) => [
          styles.retryButton,
          { backgroundColor: colors.tint, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        <Text style={[styles.retryText, { color: colors.onTint }]}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { user, isLoaded, loadSession } = useAuthStore();
  const { loadMode } = useThemeStore();
  const { startTab, isLoaded: settingsLoaded, loadSettings } = useSettingsStore();
  const segments = useSegments();
  // SDK 58: 모듈 단위 router는 라우터가 처음 그려지기 전에 부르면 예외를 던진다.
  // 앱 시작 직후 효과에서 화면을 옮기므로, 컴포넌트 안에서 받은 useRouter()를 쓴다.
  const router = useRouter();

  // 앱 최초 실행 시 세션 + 테마 + 시작 화면 설정 복원
  useEffect(() => {
    loadSession();
    loadMode();
    loadSettings();
  }, []);

  // 정상 경로(1): 세션 복원이 끝나면 스플래시를 닫는다.
  // 이 시점에 루트 Stack은 이미 그려져 있고, 바로 아래 효과가 로그인/탭 화면으로 보낸다.
  // 테마·설정 복원은 기다리지 않는다 — 기본값으로도 화면을 그릴 수 있어, 그 때문에 시작이 막히면 안 된다.
  useEffect(() => {
    if (isLoaded) hideSplashOnce();
  }, [isLoaded]);

  // 피드백 17번: 저장된 세션으로 바로 탭 화면에 들어온 경우에만 사용자가 고른 시작 탭으로 이동한다.
  // 로그인 화면을 거쳐 들어온 경우는 로그인 직후 홈을 보여주는 흐름을 유지한다.
  useEffect(() => {
    if (startTabApplied || !isLoaded || !settingsLoaded) return;
    if (segments[0] === "(auth)" || !user) {
      startTabApplied = true;
      return;
    }
    startTabApplied = true;
    if (startTab !== "index") router.replace(`/(tabs)/${startTab}`);
  }, [isLoaded, settingsLoaded, user, segments, startTab, router]);

  // 세션 로드 완료 후 로그인 여부에 따라 라우트 전환
  useEffect(() => {
    if (!isLoaded) return;

    // Google 로그인 복귀 화면(oauth2redirect)도 로그인 흐름의 일부로 본다.
    // 여기서 로그인 화면으로 replace 하면 로그인 화면이 새로 만들어져 진행 중이던 인증 요청이 사라진다.
    const first: string | undefined = segments[0];
    const inAuthGroup = first === "(auth)" || first === "oauth2redirect";

    if (!user && !inAuthGroup) {
      // 비로그인 상태인데 탭에 있으면 로그인 화면으로
      router.replace("/(auth)/login");
    } else if (user && inAuthGroup) {
      // 로그인됐는데 로그인 화면에 있으면 탭으로
      router.replace("/(tabs)");
    }
  }, [user, isLoaded, segments, router]);

  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* 소비 분석 — 화면 안에 자체 헤더(뒤로 가기)가 있어 기본 헤더는 숨긴다 */}
        <Stack.Screen name="budget-insight" options={{ headerShown: false }} />
        {/* Google 로그인 복귀 주소 — 열리자마자 로그인 화면으로 돌아가는 빈 화면. 전환 효과 없이 처리한다 */}
        <Stack.Screen name="oauth2redirect/google" options={{ headerShown: false, animation: "none" }} />
        <Stack.Screen name="modal" options={{ presentation: "modal", title: "Modal" }} />
      </Stack>
      {/* 상태바 글자색은 기기 설정이 아니라 앱에서 고른 테마를 따른다 (다크면 밝은 글자) */}
      <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
    </ThemeProvider>
  );
}

// 오류 화면 스타일 — 간격은 4/8 단위, 버튼 높이는 터치 최소 기준(iOS 44pt·Android 48dp)을 넘는 48로 맞춘다.
const styles = StyleSheet.create({
  errorWrap: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 12,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: "700",
  },
  errorBody: {
    fontSize: 15,
    lineHeight: 22,
  },
  errorDetail: {
    fontSize: 12,
  },
  retryButton: {
    marginTop: 16,
    minHeight: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  retryText: {
    fontSize: 16,
    fontWeight: "600",
  },
});
