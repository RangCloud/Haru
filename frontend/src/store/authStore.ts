/**
 * 인증 전역 상태 — Zustand + expo-secure-store
 *
 * 세션 유지 전략:
 * - 로그인 성공 시 User 정보를 SecureStore(기기 보안 저장소)에 저장
 * - 앱 재시작 시 loadSession()으로 저장된 세션을 복원
 * - 로그아웃 시 SecureStore에서 삭제 + user를 null로 초기화
 *
 * 현재 앱 데이터(가계부·일정)는 로컬 SQLite에 있으므로
 * 로그인은 개인화(이름·프로필 표시) 용도로만 사용된다.
 */

import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

const SESSION_KEY = "haru_user_session";

// 세션 복원 최대 대기 시간.
// App Store 1.0.1(32) 심사(iOS 27.2)에서 "스플래시에서 멈춤"으로 반려됐다.
// 기기 보안 저장소(키체인) 읽기가 OS·기기 상태에 따라 응답 없이 오래 걸리면
// isLoaded가 영영 true가 되지 않아 첫 화면으로 넘어가지 못한다.
// 정상이면 수십 ms 안에 끝나므로 3초를 넘기면 "비로그인"으로 보고 로그인 화면을 보여 준다.
// (사용자는 다시 로그인하거나 게스트로 들어가면 되므로, 앱이 멈추는 것보다 훨씬 낫다)
const SESSION_LOAD_TIMEOUT_MS = 3000;

/** 약속(Promise)이 ms 안에 끝나지 않으면 실패로 처리한다. 늦게 온 결과는 버린다. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

// ── 타입 ──────────────────────────────────────────────────────

export interface User {
  id: string;
  name: string;
  email?: string;
  profileImage?: string;
  provider: "google" | "apple" | "guest";
}

interface AuthState {
  user: User | null;
  isLoaded: boolean;   // SecureStore 조회 완료 여부 (false 동안은 스플래시 유지)

  loadSession: () => Promise<void>;
  signIn: (user: User) => Promise<void>;
  signOut: () => Promise<void>;
  continueAsGuest: () => Promise<void>;
}

// ── Store ──────────────────────────────────────────────────────

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoaded: false,

  /** 앱 시작 시 1회 호출 — SecureStore에서 이전 세션 복원 */
  loadSession: async () => {
    try {
      const stored = await withTimeout(
        SecureStore.getItemAsync(SESSION_KEY),
        SESSION_LOAD_TIMEOUT_MS,
      );
      if (stored) {
        set({ user: JSON.parse(stored) as User, isLoaded: true });
      } else {
        set({ user: null, isLoaded: true });
      }
    } catch {
      // 저장소 읽기 실패·시간 초과·저장값 손상(JSON 파싱 실패) 모두 비로그인 상태로 처리한다.
      // 어떤 경우에도 isLoaded를 true로 만들어 첫 화면 전환이 막히지 않게 하는 것이 목적이다.
      set({ user: null, isLoaded: true });
    }
  },

  /** 로그인 성공 시 호출 — 세션을 SecureStore에 저장하고 상태 업데이트 */
  signIn: async (user) => {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(user));
    set({ user });
  },

  /** 로그아웃 — SecureStore에서 삭제하고 상태 초기화 */
  signOut: async () => {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    set({ user: null });
  },

  /** 게스트 모드 — 로그인 없이 앱 사용. 세션을 SecureStore에 저장해 재시작 후에도 유지. */
  continueAsGuest: async () => {
    const guest: User = { id: "guest", name: "게스트", provider: "guest" };
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(guest));
    set({ user: guest });
  },
}));
