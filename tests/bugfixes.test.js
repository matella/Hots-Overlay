'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');

function makeElement(tagName, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const styleProps = new Map();

  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    value: '',
    checked: false,
    textContent: '',
    alt: '',
    title: '',
    loading: '',
    href: '',
    download: '',
    type: '',
    accept: '',
    returnValue: '',
    files: [],
    parentElement: null,
    clientWidth: 600,
    style: {
      setProperty(k, v) { styleProps.set(k, v); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
    },
    dataset: {},
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); },
    },
    get className() { return Array.from(classes).join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get children() { return children; },
    get firstChild() { return children[0] || null; },
    get lastChild() { return children[children.length - 1] || null; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentElement = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx !== -1) arr.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const arr = listeners.get(evt.type) || [];
      for (const fn of [...arr]) fn.call(el, evt);
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    set innerHTML(val) {
      if (val === '') children.length = 0;
    },
    get innerHTML() { return ''; },
  };
  return el;
}

function loadRoutesWithMocks(overrides = {}) {
  const routesPath = path.join(ROOT, 'src', 'routes.js');
  delete require.cache[routesPath];

  const registered = [];
  function makeRouter() {
    const r = {
      use() {},
      get(p, ...handlers) { registered.push({ method: 'GET', path: p, handlers }); },
      post(p, ...handlers) { registered.push({ method: 'POST', path: p, handlers }); },
    };
    return r;
  }

  const fakeConfig = {
    replayDir: overrides.replayDir || path.join(ROOT, 'replays-test'),
    toonHandle: overrides.toonHandle || '1-Hero-1-100',
    gameMode: 'Storm League',
    authToken: overrides.authToken ?? 'secret-token',
    modeLabels: {},
    port: 8080,
    twitch: {},
  };

  const fakeMatch = overrides.Match || {
    find: () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }) }) }),
    findById: () => ({ lean: () => ({ exec: async () => null }) }),
    distinct: async () => ['Storm League'],
  };

  const fakeTalentIcons = overrides.talentIcons || {
    loadHeroesForMatch: async () => {},
    resolveTalent: t => ({ tier: t.tier, id: t.name, name: `Resolved ${t.name}`, icon: `https://example.com/${t.name}.png`, type: null }),
  };

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'express') {
      const fn = () => ({});
      fn.Router = makeRouter;
      fn.json = () => (_req, _res, next) => next && next();
      fn.raw = () => (_req, _res, next) => next && next();
      return fn;
    }
    if (request === 'multer') {
      const m = () => ({ single: () => (_req, _res, next) => next && next() });
      return m;
    }
    if (request === 'express-rate-limit') return () => (_req, _res, next) => next && next();
    if (request === 'mongoose') {
      return { Types: { ObjectId: { isValid: () => true } } };
    }
    if (request === './config') return fakeConfig;
    if (request === './heroNames') return { getHeroImageUrl: h => `https://cdn.example/heroes/${h}.png` };
    if (request === './mapImages') return { getMapImageUrl: m => `/images/maps/${m.toLowerCase()}.webp` };
    if (request === './parser') return { parseReplay: () => ({}) };
    if (request === './twitch' || request === './ebs') return { verifyExtensionJWT: () => ({}), notifyNewGame: () => {} };
    if (request === './db/match.model') return { Match: fakeMatch, ProcessedFile: { exists: async () => false } };
    if (request === './talentIcons') return fakeTalentIcons;
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const mod = require(routesPath);
    return {
      mod,
      registered,
      config: fakeConfig,
      restore: () => { Module._load = origLoad; },
    };
  } catch (err) {
    Module._load = origLoad;
    throw err;
  }
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { res.statusCode = code; return res; },
    setHeader(k, v) { res.headers[k] = v; },
    json(data) { res.body = data; return res; },
  };
  return res;
}

test('BUG-1: drawXpGraph returns early when clientWidth <= 0 without throwing IndexSizeError', () => {
  const code = fs.readFileSync(path.join(ROOT, 'public', 'js', 'xp-graph.js'), 'utf8');
  let getContextCalls = 0;
  const container = makeElement('div');
  container.clientWidth = 0;
  const canvas = makeElement('canvas', 'xp-graph-canvas');
  canvas.parentElement = container;
  canvas.getContext = () => {
    getContextCalls++;
    throw new Error('Should not be called when clientWidth is 0');
  };

  const sandbox = {
    window: { devicePixelRatio: 1 },
    document: { createElement: tag => makeElement(tag) },
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  assert.doesNotThrow(() => {
    sandbox.drawXpGraph(canvas, {
      xpTimeline: [{ time: 60, lead: 500 }],
      events: [],
      duration: 600,
      myTeam: 0,
    });
  });
  assert.equal(getContextCalls, 0);
});

test('BUG-1 & BUG-2 & BUG-3: match.js unhides #match-detail before drawXpGraph, uses talent.icon, and sends Bearer token', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'public', 'js', 'match.js'), 'utf8');
  const docListeners = new Map();
  const elements = new Map();
  for (const id of [
    'loading-state', 'error-state', 'match-detail', 'section-header', 'section-replay',
    'team-col-0', 'team-col-1', 'talents-team-0', 'talents-team-1',
    'section-xp-graph', 'xp-graph-canvas', 'timeline-list', 'timeline-empty',
    'auth-dialog', 'auth-dialog-desc', 'auth-token-input',
  ]) {
    elements.set(id, makeElement('div', id));
  }
  const matchDetailEl = elements.get('match-detail');
  matchDetailEl.hidden = true;

  let hiddenWhenXpGraphRan = null;
  const fetchCalls = [];
  const storage = new Map();
  const dialog = elements.get('auth-dialog');
  dialog.showModal = () => {
    elements.get('auth-token-input').value = 'my-secret';
    dialog.returnValue = 'confirm';
    dialog.dispatchEvent({ type: 'close' });
  };

  const bodyEl = makeElement('body');
  const createdObjects = [];

  const sandbox = {
    window: { location: { search: '?id=abc123' } },
    location: { reload() {} },
    sessionStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
    URLSearchParams,
    FormData: class FakeFormData { append() {} },
    URL: {
      createObjectURL: b => { createdObjects.push(b); return 'blob:test'; },
      revokeObjectURL: () => {},
    },
    setTimeout,
    document: {
      title: '',
      body: bodyEl,
      getElementById: id => elements.get(id) || null,
      createElement: tag => makeElement(tag),
      createTextNode: text => ({ text }),
      addEventListener: (type, fn) => docListeners.set(type, fn),
    },
    drawXpGraph: () => {
      hiddenWhenXpGraphRan = matchDetailEl.hidden;
    },
    fetch: async (url, opts = {}) => {
      fetchCalls.push({ url, opts });
      if (url === '/api/matches/abc123') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'abc123',
            filename: 'DragonShire.StormReplay',
            map: 'Dragon Shire',
            gameMode: 'Storm League',
            duration: 900,
            hasReplay: true,
            xpTimeline: [{ time: 60, lead: 250 }],
            events: [],
            teams: [
              {
                teamIndex: 0,
                win: true,
                bans: [],
                players: [{
                  toonHandle: '1-Hero-1-100',
                  playerName: 'Tester',
                  hero: 'Jaina',
                  heroShort: 'jaina',
                  heroImage: 'https://cdn.example/jaina.png',
                  talents: [{ tier: 1, id: 'JainaWintersReach', name: "Winter's Reach", icon: 'https://cdn.example/talents/winters_reach.png' }],
                }],
              },
            ],
          }),
        };
      }
      if (url === '/api/matches/abc123/replay') {
        if (!opts.headers || opts.headers.Authorization !== 'Bearer my-secret') {
          return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'attachment; filename="DragonShire.StormReplay"' },
          blob: async () => ({ size: 10 }),
        };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const initFn = docListeners.get('DOMContentLoaded');
  assert.ok(initFn, 'DOMContentLoaded listener registered');
  await initFn();

  // BUG-1: #match-detail was unhidden before drawXpGraph ran
  assert.equal(hiddenWhenXpGraphRan, false);

  // BUG-3: talent icon uses talent.icon directly
  const talentsBlock = elements.get('talents-team-0');
  const firstTalentImg = talentsBlock.children[0].children[1].children[0].children[0];
  assert.equal(firstTalentImg.getAttribute('src'), 'https://cdn.example/talents/winters_reach.png');

  // BUG-2: replay download prompts on 401, saves token, retries with Bearer header & Blob
  const replayBtn = elements.get('section-replay').children[0];
  assert.equal(replayBtn.tagName, 'BUTTON');
  replayBtn.click();
  await new Promise(r => setTimeout(r, 20));

  const replayCalls = fetchCalls.filter(c => c.url === '/api/matches/abc123/replay');
  assert.equal(replayCalls.length, 2);
  assert.equal(replayCalls[1].opts.headers.Authorization, 'Bearer my-secret');
  assert.equal(createdObjects.length, 1);
});

test('BUG-2 & BUG-3 & BUG-7 & BUG-12: routes.js returns filename + resolved talents, enforces case-insensitive paths, and clamps limit >= 1', async () => {
  const replayDir = path.join(ROOT, 'replays-test');
  let limitArgSeen = null;
  let loadedHeroes = null;

  const { mod, registered, restore } = loadRoutesWithMocks({
    replayDir,
    Match: {
      find: () => ({
        sort: () => ({
          limit: n => {
            limitArgSeen = n;
            const arr = [];
            arr.lean = async () => [];
            return arr;
          },
          lean: async () => [],
        }),
      }),
      findById: () => ({
        lean: () => ({
          exec: async () => ({
            _id: '507f1f77bcf86cd799439011',
            filename: 'TestReplay.StormReplay',
            replayPath: null,
            gameDate: new Date('2026-01-01T00:00:00Z'),
            map: 'Cursed Hollow',
            gameMode: 'Storm League',
            duration: 1000,
            teams: [{
              teamIndex: 0,
              win: true,
              bans: [],
              players: [{
                toonHandle: '1-Hero-1-100',
                playerName: 'Tester',
                hero: 'Jaina',
                heroShort: 'jaina',
                talents: [{ tier: 1, name: 'JainaWintersReach' }],
              }],
            }],
            events: [],
            xpTimeline: [],
          }),
        }),
      }),
      distinct: async () => ['Storm League'],
    },
    talentIcons: {
      loadHeroesForMatch: async heroes => { loadedHeroes = heroes; },
      resolveTalent: t => ({
        tier: t.tier,
        id: t.name,
        name: "Winter's Reach",
        icon: 'https://raw.githubusercontent.com/heroespatchnotes/heroes-talents/master/images/talents/storm_ui_icon.png',
        type: 'Q',
      }),
    },
  });

  try {
    // BUG-12: parseBoundedLimit
    assert.equal(mod._internals.parseBoundedLimit('0', 10, 10), 1);
    assert.equal(mod._internals.parseBoundedLimit('-5', 10, 10), 1);
    assert.equal(mod._internals.parseBoundedLimit(undefined, 10, 10), 10);
    assert.equal(mod._internals.parseBoundedLimit('999', 10, 10), 10);

    // /recent?limit=0 clamps to 1 (never 0)
    const recentRoute = registered.find(r => r.method === 'GET' && r.path === '/recent');
    const recentRes = makeRes();
    await recentRoute.handlers[recentRoute.handlers.length - 1]({ query: { limit: '0' } }, recentRes);
    assert.equal(recentRes.statusCode, 200);
    assert.equal(limitArgSeen, 1);

    // /recent-full?limit=0 clamps to 1 (never 0)
    limitArgSeen = null;
    const recentFullRoute = registered.find(r => r.method === 'GET' && r.path === '/recent-full');
    const recentFullRes = makeRes();
    await recentFullRoute.handlers[recentFullRoute.handlers.length - 1]({ query: { limit: '0' } }, recentFullRes);
    assert.equal(recentFullRes.statusCode, 200);
    assert.equal(limitArgSeen, 1);

    // BUG-2 & BUG-3: /matches/:id includes filename and resolved talent icons
    const detailRoute = registered.find(r => r.method === 'GET' && r.path === '/matches/:id');
    const detailRes = makeRes();
    await detailRoute.handlers[detailRoute.handlers.length - 1](
      { params: { id: '507f1f77bcf86cd799439011' } },
      detailRes,
    );
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.body.filename, 'TestReplay.StormReplay');
    assert.deepEqual(loadedHeroes, ['Jaina']);
    assert.equal(
      detailRes.body.teams[0].players[0].talents[0].icon,
      'https://raw.githubusercontent.com/heroespatchnotes/heroes-talents/master/images/talents/storm_ui_icon.png',
    );

    // BUG-7: ensurePathWithin allows Windows casing differences and blocks traversal
    if (process.platform === 'win32') {
      const upperDir = replayDir.toUpperCase();
      const lowerFile = path.join(replayDir.toLowerCase(), 'match.StormReplay');
      assert.doesNotThrow(() => mod._internals.ensurePathWithin(upperDir, lowerFile));
    }
    assert.throws(() => mod._internals.ensurePathWithin(replayDir, path.join(replayDir, '..', 'secret.txt')));
  } finally {
    restore();
  }
});

test('BUG-9 & BUG-10: twitch-extension config omits authToken and overlay filters new_game events', async () => {
  // BUG-10: config.js must not save authToken into broadcaster configuration
  const configCode = fs.readFileSync(path.join(ROOT, 'twitch-extension', 'js', 'config.js'), 'utf8');
  const cfgElements = new Map();
  for (const id of ['server-url', 'player', 'game-mode', 'overlay-position', 'overlay-hidden', 'save-btn', 'status']) {
    cfgElements.set(id, makeElement('input', id));
  }
  cfgElements.get('server-url').value = 'https://ebs.example';
  cfgElements.get('player').value = 'Tracked#1';

  let savedCfgContent = null;
  let onAuthConfigCb = null;
  const cfgSandbox = {
    Blob: class FakeBlob { constructor(parts) { this.size = Buffer.byteLength(parts.join('')); } },
    document: { getElementById: id => cfgElements.get(id) || null },
    window: {
      Twitch: {
        ext: {
          onAuthorized: cb => { onAuthConfigCb = cb; },
          configuration: {
            broadcaster: null,
            set: (_seg, _ver, content) => { savedCfgContent = content; },
          },
        },
      },
    },
  };
  vm.createContext(cfgSandbox);
  vm.runInContext(configCode, cfgSandbox);
  onAuthConfigCb();
  cfgElements.get('save-btn').click();
  assert.ok(savedCfgContent);
  const parsedCfg = JSON.parse(savedCfgContent);
  assert.equal('authToken' in parsedCfg, false);

  // BUG-9 & BUG-10: overlay.js ignores authToken and filters WS new_game by resolvedHandles & gameMode
  const overlayCode = fs.readFileSync(path.join(ROOT, 'twitch-extension', 'js', 'overlay.js'), 'utf8');
  const ovElements = new Map();
  for (const id of ['portrait-overlay', 'win-count', 'loss-count', 'win-rate', 'mode-label', 'portrait-row']) {
    ovElements.set(id, makeElement('div', id));
  }

  let wsInstance = null;
  const ovFetchCalls = [];
  let onAuthOverlayCb = null;

  class FakeWS {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      wsInstance = this;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, payload) {
      for (const fn of this.listeners.get(type) || []) fn(payload);
    }
  }

  const ovSandbox = {
    URLSearchParams,
    WebSocket: FakeWS,
    setTimeout: () => 0,
    clearTimeout: () => {},
    console: { log() {}, warn() {}, error() {} },
    document: {
      getElementById: id => ovElements.get(id) || null,
      createElement: tag => makeElement(tag),
    },
    fetch: async (url, opts = {}) => {
      ovFetchCalls.push({ url, opts });
      if (url.includes('/api/modes')) {
        return { ok: true, json: async () => ({ labels: {} }) };
      }
      if (url.includes('/api/today')) {
        return {
          ok: true,
          json: async () => ({
            player: ['1-Hero-1-100'],
            games: [],
            stats: { wins: 0, losses: 0, winRate: 0 },
          }),
        };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
    window: {
      Twitch: {
        ext: {
          onError: () => {},
          onContext: () => {},
          listen: () => {},
          unlisten: () => {},
          onAuthorized: cb => { onAuthOverlayCb = cb; },
          configuration: {
            broadcaster: {
              content: JSON.stringify({
                serverUrl: 'https://ebs.example',
                authToken: 'should-never-be-sent',
                player: 'Tracked#1',
                gameMode: 'Storm League',
              }),
            },
          },
        },
      },
    },
  };
  vm.createContext(ovSandbox);
  vm.runInContext(overlayCode, ovSandbox);
  await onAuthOverlayCb();
  await new Promise(r => setTimeout(r, 20));

  for (const call of ovFetchCalls) {
    assert.equal(call.opts.headers, undefined);
  }

  const row = ovElements.get('portrait-row');
  assert.equal(row.children.length, 0);

  // Non-tracked player -> ignored
  wsInstance.emit('message', {
    data: JSON.stringify({
      type: 'new_game',
      game: { toonHandle: '1-Hero-1-999', hero: 'Valla', gameMode: 'Storm League', win: true },
    }),
  });
  assert.equal(row.children.length, 0);

  // Tracked player, wrong mode -> ignored
  wsInstance.emit('message', {
    data: JSON.stringify({
      type: 'new_game',
      game: { toonHandle: '1-Hero-1-100', hero: 'Valla', gameMode: 'Quick Match', win: true },
    }),
  });
  assert.equal(row.children.length, 0);

  // Tracked player, matching mode -> added
  wsInstance.emit('message', {
    data: JSON.stringify({
      type: 'new_game',
      game: { toonHandle: '1-Hero-1-100', hero: 'Jaina', gameMode: 'Storm League', win: true },
    }),
  });
  assert.equal(row.children.length, 1);
});

test('BUG-10 & BUG-11: twitch-extension viewer resolves relative mapImage against ebsUrl and sends no authToken', async () => {
  const viewerCode = fs.readFileSync(path.join(ROOT, 'twitch-extension', 'js', 'viewer.js'), 'utf8');
  const gameList = makeElement('div', 'game-list');
  const fetchCalls = [];
  let onAuthCb = null;

  const sandbox = {
    URLSearchParams,
    console: { log() {}, error() {} },
    document: {
      getElementById: id => (id === 'game-list' ? gameList : null),
      createElement: tag => makeElement(tag),
    },
    fetch: async (url, opts = {}) => {
      fetchCalls.push({ url, opts });
      return {
        ok: true,
        json: async () => ({
          games: [{
            map: 'Cursed Hollow',
            mapImage: '/images/maps/cursed hollow.webp',
            result: 'win',
            myTeam: [{ hero: 'Jaina', heroImage: 'https://cdn.example/jaina.png', playerName: 'Tester', isMe: true }],
            theirTeam: [{ hero: 'Valla', heroImage: 'https://cdn.example/valla.png', playerName: 'Enemy', isMe: false }],
          }],
        }),
      };
    },
    window: {
      Twitch: {
        ext: {
          listen: () => {},
          onAuthorized: cb => { onAuthCb = cb; },
          configuration: {
            broadcaster: {
              content: JSON.stringify({
                serverUrl: 'https://ebs.example/',
                authToken: 'should-never-be-sent',
                player: 'Tester',
                gameMode: 'Storm League',
              }),
            },
          },
        },
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(viewerCode, sandbox);
  onAuthCb();
  await new Promise(r => setTimeout(r, 20));

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].opts.headers, undefined);
  assert.equal(gameList.children.length, 1);
  const card = gameList.children[0];
  assert.equal(
    card.style.getPropertyValue('--map-img'),
    'url(https://ebs.example/images/maps/cursed%20hollow.webp)',
  );
});
