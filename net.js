// Supabase Realtime(Broadcast + Presence) 얇은 래퍼. DB 테이블은 쓰지 않습니다.
'use strict';
window.Net = (() => {
  const cfg = () => window.GAME_CONFIG || {};
  let client = null, channel = null, meMeta = null, handlers = null;

  // SUPABASE_URL 을 'local-test' 로 두면 서버 없이 같은 PC의 브라우저 탭끼리 테스트할 수 있음
  const isLocal = () => cfg().SUPABASE_URL === 'local-test' || /[?&]local=1/.test(location.search);
  function configured() {
    const c = cfg();
    return isLocal() || !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY);
  }

  const Local = {
    bc: null, peers: {}, hb: null,
    emit() {
      const list = Object.values(this.peers).map((p) => p.meta);
      list.push(meMeta);
      list.sort((a, b) => (a.joinedAt - b.joinedAt) || (a.id < b.id ? -1 : 1));
      if (handlers) handlers.onPresence(list);
    },
    join(room) {
      this.peers = {};
      this.bc = new BroadcastChannel('kongal-local-' + room);
      this.bc.onmessage = ({ data }) => {
        if (data.kind === 'p') { const isNew = !this.peers[data.meta.id]; this.peers[data.meta.id] = { meta: data.meta, last: Date.now() }; if (isNew || data.changed) this.emit(); }
        else if (data.kind === 'bye') { delete this.peers[data.id]; this.emit(); }
        else if (data.kind === 'm' && handlers) handlers.onMsg(data.msg);
      };
      const beat = (changed) => this.bc && this.bc.postMessage({ kind: 'p', meta: meMeta, changed });
      this.beat = beat;
      this.hb = setInterval(() => {
        beat(false);
        let dirty = false;
        for (const id of Object.keys(this.peers)) if (Date.now() - this.peers[id].last > 4000) { delete this.peers[id]; dirty = true; }
        if (dirty) this.emit();
      }, 1000);
      beat(true); this.emit();
    },
    leave() {
      if (!this.bc) return;
      this.bc.postMessage({ kind: 'bye', id: meMeta && meMeta.id });
      clearInterval(this.hb); this.bc.close(); this.bc = null;
    },
  };

  function loadLib() {
    return new Promise((resolve, reject) => {
      if (window.supabase && window.supabase.createClient) return resolve();
      const s = document.createElement('script');
      s.src = cfg().SUPABASE_JS_CDN || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Supabase 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'));
      document.head.appendChild(s);
    });
  }

  function flattenPresence(state) {
    const out = [];
    for (const key of Object.keys(state)) {
      const metas = state[key];
      if (metas && metas.length) {
        const m = metas[metas.length - 1];
        out.push({ id: m.id || key, name: m.name, tank: m.tank, joinedAt: m.joinedAt || 0 });
      }
    }
    out.sort((a, b) => (a.joinedAt - b.joinedAt) || (a.id < b.id ? -1 : 1));
    return out;
  }

  // room: 방 코드, me: {id,name,tank,joinedAt}, h: {onMsg(msg), onPresence(list), onStatus(text)}
  async function join(room, me, h) {
    if (isLocal()) { await leave(); handlers = h; meMeta = me; Local.join(room); return; }
    await loadLib();
    const c = cfg();
    if (!client) {
      client = window.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { params: { eventsPerSecond: 20 } },
      });
    }
    await leave();
    handlers = h; meMeta = me;
    const ch = client.channel((c.CHANNEL_PREFIX || 'kongal-room-') + room, {
      config: { broadcast: { self: false, ack: false }, presence: { key: me.id } },
    });
    channel = ch;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (channel === ch && handlers) handlers.onMsg(payload); });
    ch.on('presence', { event: 'sync' }, () => {
      if (channel === ch && handlers) handlers.onPresence(flattenPresence(ch.presenceState()));
    });
    await new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('서버 연결 시간이 초과됐어요.')); } }, 12000);
      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try { await ch.track(meMeta); } catch (e) { /* 재시도는 다음 SUBSCRIBED 때 */ }
          if (handlers && handlers.onStatus) handlers.onStatus('ok');
          if (!done) { done = true; clearTimeout(timer); resolve(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (handlers && handlers.onStatus && channel === ch) handlers.onStatus(status);
          if (!done && status !== 'CLOSED') { done = true; clearTimeout(timer); reject(new Error('서버 연결 실패 (' + status + '). config.js 의 주소·키를 확인해 주세요.')); }
        }
      });
    });
  }

  function send(msg) {
    if (Local.bc) { Local.bc.postMessage({ kind: 'm', msg }); return; }
    if (!channel) return;
    channel.send({ type: 'broadcast', event: 'm', payload: msg }).catch(() => {});
  }

  async function updateMe(patch) {
    if (Local.bc) { meMeta = Object.assign({}, meMeta, patch); Local.beat(true); Local.emit(); return; }
    if (!channel || !meMeta) return;
    meMeta = Object.assign({}, meMeta, patch);
    try { await channel.track(meMeta); } catch (e) { /* 무시 */ }
  }

  async function leave() {
    Local.leave();
    if (channel && client) {
      const ch = channel; channel = null;
      try { await ch.untrack(); } catch (e) { /* 무시 */ }
      try { await client.removeChannel(ch); } catch (e) { /* 무시 */ }
    }
    channel = null;
  }

  return { configured, join, send, updateMe, leave, connected: () => !!channel || !!Local.bc };
})();
