(function () {
  'use strict';

  const gameList = document.getElementById('game-list');

  let ebsUrl = null;
  let player = null;
  let gameMode = null;

  // ─── URL helpers ─────────────────────────────────────────────────

  function resolveUrl(p) {
    if (!p || typeof p !== 'string') return null;
    if (p.startsWith('https://') || p.startsWith('http://')) return p;
    if (p.startsWith('/')) return ebsUrl ? ebsUrl.replace(/\/+$/, '') + p : p;
    return null;
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return url.startsWith('/') || url.startsWith('https://') || url.startsWith('http://');
  }

  // ─── Render helpers ──────────────────────────────────────────────

  function makeHeroIcon(hero, isMe) {
    const wrap = document.createElement('div');
    wrap.className = 'hero-icon' + (isMe ? ' is-me' : '');

    const img = document.createElement('img');
    const heroUrl = resolveUrl(hero.heroImage);
    if (heroUrl && isSafeUrl(heroUrl)) {
      img.setAttribute('src', heroUrl);
    }
    img.alt = hero.hero;
    img.loading = 'lazy';
    img.onerror = () => { img.style.opacity = '0.3'; };

    const tip = document.createElement('span');
    tip.className = 'tooltip';
    tip.textContent = hero.playerName || hero.hero;

    wrap.appendChild(img);
    wrap.appendChild(tip);
    return wrap;
  }

  function makeHeroRow(heroes, className) {
    const row = document.createElement('div');
    row.className = 'hero-row ' + className;
    for (const hero of heroes) {
      row.appendChild(makeHeroIcon(hero, hero.isMe));
    }
    return row;
  }

  function renderGame(game) {
    const card = document.createElement('div');
    card.className = 'game-card';
    const mapUrl = resolveUrl(game.mapImage);
    if (mapUrl && isSafeUrl(mapUrl)) {
      card.style.setProperty('--map-img', `url(${encodeURI(mapUrl)})`);
    }

    const badge = document.createElement('div');
    badge.className = 'result-badge ' + (game.result === 'win' ? 'win' : 'loss');
    badge.textContent = game.result === 'win' ? 'Victory' : 'Defeat';

    card.appendChild(makeHeroRow(game.myTeam, 'my-team'));
    card.appendChild(badge);
    card.appendChild(makeHeroRow(game.theirTeam, 'their-team'));
    return card;
  }

  function renderGames(games) {
    gameList.innerHTML = '';
    for (const game of games) {
      gameList.appendChild(renderGame(game));
    }
  }

  // ─── Data fetching ───────────────────────────────────────────────

  async function fetchGames() {
    if (!ebsUrl) return;

    const params = new URLSearchParams({ limit: 10 });
    if (player) params.set('player', player);
    if (gameMode) params.set('mode', gameMode);

    try {
      const res = await fetch(`${ebsUrl}/api/recent-full?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      renderGames(data.games || []);
    } catch (err) {
      console.error('[HotS Overlay] fetch failed:', err.message);
    }
  }

  // ─── Session stats ───────────────────────────────────────────────

  function renderSessionStats(session) {
    let container = document.getElementById('session-stats');
    if (!container) return;

    const record = document.createElement('div');
    record.className = 'session-record';
    record.textContent = `${session.wins}W / ${session.losses}L`;

    const heroes = document.createElement('div');
    heroes.className = 'session-heroes';
    for (const entry of session.heroes) {
      heroes.appendChild(makeHeroIcon(
        { hero: entry.hero, heroImage: entry.heroImage, playerName: entry.hero },
        false,
      ));
    }

    container.innerHTML = '';
    container.appendChild(record);
    container.appendChild(heroes);
  }

  // ─── PubSub handler ──────────────────────────────────────────────

  function onPubSubMessage(_target, _contentType, rawMessage) {
    try {
      const msg = JSON.parse(rawMessage);
      if (msg.type === 'session_stats' && msg.session) {
        renderSessionStats(msg.session);
        // Re-fetch the full game list so new games appear
        fetchGames();
      }
    } catch (err) {
      console.error('[HotS Overlay] PubSub parse error:', err.message);
    }
  }

  // ─── Twitch Extension lifecycle ──────────────────────────────────

  window.Twitch.ext.onAuthorized(() => {
    // Read broadcaster configuration saved via config.html
    const cfg = window.Twitch.ext.configuration.broadcaster;
    if (cfg && cfg.content) {
      try {
        const saved = JSON.parse(cfg.content);
        ebsUrl = saved.serverUrl || null;
        player = saved.player || null;
        gameMode = saved.gameMode || null;
      } catch {}
    }

    fetchGames();

    window.Twitch.ext.listen('broadcast', onPubSubMessage);
  });
})();
