// ================================================================
//  콩알포 대작전 — 설정 파일 (이 파일 한 곳만 고치면 됩니다)
// ================================================================
//  Supabase 대시보드 → Project Settings → API 에서 복사해 넣으세요.
//   - SUPABASE_URL : Project URL  (예: https://abcdefgh.supabase.co)
//   - SUPABASE_ANON_KEY : anon / public 키 (publishable key)
//  ※ 데이터베이스 테이블은 필요 없습니다. Realtime(Broadcast·Presence)만 씁니다.
//  ※ 비워 두면 온라인 방 기능만 꺼지고, 1인·같이하기 모드는 그대로 됩니다.
window.GAME_CONFIG = {
  SUPABASE_URL: "https://xpvffvecdjwkldohuuyl.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_QWptpKPoqMPtNzYGU_VHDQ_OhPhd8Ca",

  // supabase-js 라이브러리 주소 (보통 바꿀 필요 없음)
  SUPABASE_JS_CDN: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",

  // 방 이름 앞에 붙는 접두어 (같은 Supabase 프로젝트를 다른 게임과 같이 쓸 때 구분용)
  CHANNEL_PREFIX: "kongal-room-",
};
