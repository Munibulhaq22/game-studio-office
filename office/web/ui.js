// The control panel: talking to the manager, approvals, the team, finished work and accounts.
import { showPeople, clearPeople, select as lookAt, look, setBoard, photo, onPick } from './office.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const BUSY = new Set(['working', 'thinking', 'waiting']);
const ZONES = [['lead', 'Management and planning'], ['dev', 'Development'], ['qa', 'Testing'], ['design', 'Game design'], ['art', 'Art'], ['sound', 'Sound'], ['biz', 'Business'], ['temp', 'Helpers']];
let data = null, chosen = null, session = localStorage.getItem('last') ?? '', soundOn = localStorage.getItem('sound') === 'on', tab = 'talk';

// ---------- sounds ----------
// made by make_chime.py; off until the CEO turns them on, then remembered
const sounds = Object.fromEntries(['done', 'ask', 'error', 'start', 'sent'].map(name => [name, new Audio(name + '.wav')]));
function play(name) {
  if (!soundOn) return;
  const a = sounds[name];
  a.currentTime = 0;
  if (name === 'sent') { a.preservesPitch = false; a.playbackRate = 0.97 + Math.random() * 0.06; }      // heard often, so never quite the same
  a.play().catch(() => {});      // the browser may block it until the page is clicked
}

async function send(path, body) {
  const r = await fetch('api/' + path, { method: 'POST', headers: { 'X-Office': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await r.json().catch(() => ({ error: 'The office did not accept that.' }));
  if (answer.error) throw new Error(answer.error);
  return answer;
}
let shownError = '';
function fail(e) { shownError = e instanceof TypeError ? 'The office is not running. Start it again, then retry.' : e.message; drawError(); play('error'); }
function drawError() {
  let text = shownError || data?.error || '';
  if (text.startsWith('Not logged in')) text = 'Claude is not connected yet, so this task has not started. Connect Claude, then send it again.';
  $('error').textContent = text;
  $('error').hidden = !text;
}

// ---------- text ----------
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
const span = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round(s % 3600 / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
const status = p => ({ working: p.doing || 'Working', thinking: p.doing || 'Thinking', waiting: 'Needs your answer', stopped: 'Stopped before finishing', idle: 'Available',
  done: p.doing || (p.id === 'manager' ? 'Waiting for your next task' : 'Finished') })[p.state];
function inline(text) {      // text is already escaped
  return text.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function format(text) {
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return safe.split(/(```[\s\S]*?(?:```|$))/).map(part => {
    if (part.startsWith('```')) return `<pre><code>${part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')}</code></pre>`;
    let html = '', list = '';
    const close = () => { if (list) html += `</${list}>`; list = ''; };
    for (const line of part.split('\n')) {
      const item = line.match(/^\s*(?:([-*])|\d+[.)])\s+(.*)/), head = line.match(/^#+\s+(.*)/);
      if (item) { const kind = item[1] ? 'ul' : 'ol'; if (list !== kind) { close(); html += `<${kind}>`; list = kind; } html += `<li>${inline(item[2])}</li>`; }
      else if (line.trim()) { close(); html += head ? `<h3>${inline(head[1])}</h3>` : `<p>${inline(line)}</p>`; }
    }
    close();
    return html;
  }).join('');
}

// ---------- talk ----------
let chatKey = '';
const named = id => data.people.find(p => p.id === id) ?? data.people[0];
function bubble(m) {
  if (m.who === 'ceo') {
    const [task, allow] = m.text.split('\n\nImages and sounds: '), e = el('div', { className: 'msg ceo' }), reader = named(m.to ?? 'manager'), busy = data.busyJobs?.includes(m.job);
    if (m.to) e.append(el('small', { className: 'to', textContent: 'To ' + reader.name }));
    e.append(task, ...(allow ? [el('small', { textContent: 'Images and sounds: ' + allow })] : []), ...(m.waiting && busy ? [el('small', { className: 'unread', textContent: `${reader.name} reads this after the current step` })] : []));
    if (busy && !data.chat.some(o => (o.who === 'ceo' || o.auto) && o.job === m.job && o.at > m.at)) {
      const back = () => { if (!$('text').value.trim()) { $('text').value = task; to = m.to ? [m.to] : []; drawTo(); $('text').focus(); } };
      e.append(el('span', { className: 'undo' }, el('button', { type: 'button', textContent: 'Stop', onclick: ev => halt(ev.currentTarget, { job: m.job }) }), el('button', { type: 'button', textContent: 'Stop and edit', onclick: ev => { back(); halt(ev.currentTarget, { job: m.job }); } })));
    }
    return e;
  }
  const p = named(m.who), words = el('div', { innerHTML: format(m.text) });
  if (m.auto) return el('div', { className: 'msg them auto' }, face(p, 34), el('div', {}, el('small', { className: 'to', textContent: 'Cleo to Claude, autopilot' }), el('div', { innerHTML: format(m.text.split('\n\nImages and sounds: ')[0]) })));
  if (p.id !== 'manager') words.prepend(el('button', { className: 'name', type: 'button', textContent: p.name, onclick: () => choose(p.id) }));
  return el('div', { className: 'msg them' }, face(p, 34), words);
}
function drawTalk() {
  const { chat, running, studio } = data, fresh = !chat.length;
  $('welcome').hidden = !fresh;
  const key = JSON.stringify([data.session, chat, data.busyJobs]);
  if (key !== chatKey) {
    const box = $('scroll'), atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80 || !chatKey.startsWith(JSON.stringify([data.session]).slice(0, -1));
    chatKey = key;
    $('chat').replaceChildren(...chat.map(bubble));
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  drawNow(running);
  drawPilot();
  const blank = isNew();
  drawTo(blank);
  drawProject();
  const whose = keyFor(data.session, to[0]);
  if ($('allow').dataset.for !== whose) { $('allow').dataset.for = whose; $('allow').value = blank && !to.length ? localStorage.getItem('allow') ?? '' : agreed()[whose] ?? ''; }
  $('stop').hidden = $('halt').hidden = !(studio && running);
  if (!$('stop').disabled) $('stop').textContent = data.people.filter(p => BUSY.has(p.state)).length > 1 ? 'Stop everyone' : 'Stop work';
  $('connect').hidden = !data.claude?.found || !data.claude.known || data.claude.ok;
  const skipped = data.skipped ?? [];
  $('skipped').hidden = !skipped.length;
  if ($('skipped').dataset.n !== data.session + skipped.length) {
    $('skipped').dataset.n = data.session + skipped.length;
    $('skipped').firstChild.textContent = `${skipped.length} ${skipped.length === 1 ? 'step was' : 'steps were'} left out because ${skipped.length === 1 ? 'it needs' : 'they need'} you`;
    $('skipped').lastChild.replaceChildren(...skipped.map(r => el('li', { textContent: `${r.who}: ${r.text}`, title: r.detail })));
  }
  drawRequests();
  drawError();
}
/** The autopilot: what Cleo is doing, and the button for the composer. */
function drawPilot() {
  const p = data.pilot, on = p?.state === 'on', key = p ? data.session + p.state + p.used + '/' + p.steps : '';
  $('pilot').hidden = !p || hiddenPilot === key;
  if (p) {
    $('pilot').dataset.state = p.state;
    $('pilot').querySelector('b').textContent = { on: `Autopilot is on, ${p.used} of ${p.steps} tasks given`, paused: 'Autopilot is paused', done: `Autopilot is finished, ${p.used} ${p.used === 1 ? 'task' : 'tasks'} given` }[p.state];
    $('pilot').querySelector('span').textContent = on ? p.thinking ? 'Cleo is choosing the next task' : p.why || 'Cleo gives the next task when this one is done' : p.why;
    $('p-go').hidden = on;
    $('p-go').textContent = p.state === 'done' ? '5 more tasks' : 'Continue';
    $('p-off').textContent = on ? 'Turn off' : 'Hide';
    $('p-off').onclick = async () => { if (!on) { hiddenPilot = key; return drawPilot(); } try { await send('pilot', { session: data.session, on: false }); await poll(); } catch (e) { fail(e); } };
  }
  $('auto').hidden = on || to.some(id => id !== 'manager') || !data.studio;
  if ($('auto').hidden) $('after').value = '';
  $('send').textContent = $('after').value ? 'Start autopilot' : data.studio && data.chat.length ? 'Send' : 'Give task';
}
let hiddenPilot = '';
$('p-go').onclick = async () => {
  const p = data.pilot, left = p.steps - p.used;
  try { await send('pilot', { session: data.session, on: true, steps: p.state === 'done' ? 5 : [3, 5, 10, 20].find(n => n >= left) ?? 20, media: p.media }); shownError = ''; await poll(); } catch (e) { fail(e); }
};
$('after').onchange = () => data && drawTalk();
/** Who is busy right now and with what, under the chat. */
function drawNow(running) {
  const busy = data.people.filter(p => BUSY.has(p.state) && (p.id !== 'manager' || p.state !== 'waiting')), box = $('now'), atEnd = $('scroll').scrollHeight - $('scroll').scrollTop - $('scroll').clientHeight < 80;
  const list = running && !busy.length ? [data.people[0]] : running ? busy : [], had = box.children.length;
  for (const row of [...box.children]) if (!list.some(p => p.id === row.dataset.id)) row.remove();
  for (const p of list) {
    let row = box.querySelector(`[data-id="${p.id}"] .nowrow`);
    if (!row) { row = el('button', { className: 'nowrow', onclick: () => choose(p.id) }, face(p, 30), el('span', {}, el('b', { textContent: p.name }), ' ', el('span', { className: 'soft' })), el('i', { className: 'pulse' })); const line = el('div', { className: 'nowline' }, row, ...(data.studio ? [el('button', { type: 'button', className: 'btn stop', textContent: 'Stop', ariaLabel: `Stop ${p.name}`, onclick: e => halt(e.currentTarget, { who: p.id }) })] : [])); line.dataset.id = p.id; row.dataset.id = ''; box.append(line); }
    row.querySelector('.soft').textContent = BUSY.has(p.state) ? status(p) : 'Working';
    row.classList.toggle('ask', p.state === 'waiting');
  }
  if (atEnd && box.children.length !== had) $('scroll').scrollTop = $('scroll').scrollHeight;
}
const cards = new Map();
function drawRequests() {
  for (const [id, card] of cards) if (!data.requests.some(r => r.id === id)) { card.remove(); cards.delete(id); }
  for (const r of data.requests) {
    if (cards.has(r.id)) continue;
    const card = r.questions ? questionCard(r) : approvalCard(r);
    cards.set(r.id, card);
    $('requests').append(card);
    if (tab !== 'talk') { $('tab-talk').dataset.n = '!'; $('tab-talk').title = 'Needs you'; }
  }
}
async function answer(card, body) {
  card.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try { await send('answer', { session: data.session, ...body }); shownError = ''; } catch (e) { fail(e); }
  poll();
}
function approvalCard(r) {
  const card = el('div', { className: 'request' }, el('p', {}, el('b', { textContent: `${r.who} asks: ` }), r.text), el('pre', { textContent: r.detail }));
  const button = (label, choice, main) => el('button', { className: 'btn' + (main ? ' main' : ''), textContent: label, onclick: () => answer(card, { id: r.id, choice }) });
  card.append(el('div', { className: 'row-btns' }, button('Allow', 'allow', true), ...(r.always ? [button('Allow every time', 'always')] : []), button('Don’t allow', 'deny')));
  return card;
}
function questionCard(r) {
  const form = el('form', { className: 'request' });
  r.questions.forEach((q, i) => {
    const set = el('fieldset', {}, el('legend', { textContent: q.question }));
    for (const o of q.options ?? []) set.append(el('label', { className: 'check' }, el('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: 'q' + i, value: o.label }), el('span', {}, o.label, el('small', { textContent: o.description ?? '' }))));
    set.append(el('input', { type: 'text', name: 'own' + i, placeholder: 'Or write your own answer', ariaLabel: 'Your own answer' }));
    form.append(set);
  });
  form.append(el('div', { className: 'row-btns' }, el('button', { className: 'btn main', textContent: 'Answer' })));
  form.onsubmit = e => {
    e.preventDefault();
    const given = new FormData(form), answers = {};
    r.questions.forEach((q, i) => { answers[q.question] = [...given.getAll('q' + i), given.get('own' + i).trim()].filter(Boolean).join(', '); });
    if (Object.values(answers).some(a => !a)) return fail(new Error('Choose or write an answer for each question.'));
    answer(form, { id: r.id, choice: 'allow', answers });
  };
  return form;
}
// ---------- who a message goes to ----------
let to = [];      // nobody chosen means the manager
const keyFor = (sid, id) => id && id !== 'manager' ? `${sid}/${id}` : sid;
const join = list => list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0] ?? '';
/** "Kai: fix the jump. Nova: colour the menu" is two tasks for two people. */
function split(text) {
  if (to.length) return to.map(id => ({ to: id, text }));
  const crew = data.people.filter(p => p.zone !== 'temp'), n = crew.map(p => p.name).join('|');
  const found = [...text.matchAll(new RegExp(`(^|\\n|[.!?]\\s+)\\s*@?((?:${n})(?:\\s*(?:,|&|\\band\\b)\\s*(?:${n}))*)\\s*:\\s*`, 'gi'))];
  if (!found.length || text.slice(0, found[0].index + found[0][1].length).trim()) return [{ to: 'manager', text }];
  return found.flatMap((m, i) => {
    const next = found[i + 1], part = text.slice(m.index + m[0].length, next ? next.index + next[1].length : undefined).trim();
    return part ? m[2].split(/\s*(?:,|&|\band\b)\s*/i).map(name => ({ to: crew.find(p => p.name.toLowerCase() === name.toLowerCase()).id, text: part })) : [];
  });
}
function drawTo(fresh = isNew()) {
  const key = to.join() + data.people.length;
  if ($('chips').dataset.key !== key) {
    $('chips').dataset.key = key;
    $('chips').replaceChildren(...(to.length ? to : ['manager']).map(id => { const p = named(id); return el('span', { className: 'chip' }, face(p, 24), p.id === 'manager' ? 'Claude, manager' : p.name,
      ...(p.id === 'manager' ? [] : [el('button', { type: 'button', textContent: '×', ariaLabel: `Take ${p.name} off`, onclick: () => { to = to.filter(x => x !== id); drawTo(); } })])); }));
    if (!$('crew').children.length) $('crew').append(...data.people.filter(p => p.zone !== 'temp' && p.id !== 'manager').map(p => { const b = el('button', { type: 'button', title: p.head ? `${p.role}, head of ${p.head.toLowerCase()}` : p.role, onclick: () => { to = to.includes(p.id) ? to.filter(x => x !== p.id) : [...to, p.id]; drawTo(); } }, face(p, 38), p.name, ...(p.head ? [el('small', { textContent: 'Head' })] : [])); b.dataset.id = p.id; return b; }));
    for (const b of $('crew').children) b.setAttribute('aria-pressed', to.includes(b.dataset.id));
  }
  const text = $('text').value.trim(), goes = text ? [...new Set(split(text).map(t => t.to))] : to, direct = goes.filter(id => id !== 'manager').map(id => named(id).name);
  $('hint').textContent = direct.length ? `Goes straight to ${join(direct)}${direct.length > 1 ? ', at the same time' : ''}` : fresh ? `Starts a new chat in ${nameOf(place)}` : data.running ? 'Send more any time' : 'Enter to send';
  $('text').placeholder = to.length ? `Write to ${join(to.map(id => named(id).name))}` : 'Give the team a task, or start with a name, like “Kai: fix the jump”';
}
$('text').oninput = () => data && drawTo();
$('choose').onclick = () => { const open = $('crew').hidden; $('crew').hidden = !open; $('choose').setAttribute('aria-expanded', open); $('choose').textContent = open ? 'Done' : 'Choose people'; };

const made = new Set();      // projects started from this page a moment ago
let line = Promise.resolve();
async function deliver(tasks, allow, folder, steps) {
  const now = session || data.session, old = made.has(now) || data.sessions.some(s => s.id === now && s.studio) ? now : null, known = agreed();
  const loud = tasks.filter(t => ['echo', 'lyra'].includes(t.to)).length;
  const share = t => !(Number(allow) > 0) || t.to === 'manager' || tasks.length === 1 ? allow : !loud ? String(Math.floor(allow / tasks.length)) : ['echo', 'lyra'].includes(t.to) ? String(Math.floor(allow / loud)) : '0';
  const result = await send('task', { session: old, folder, tasks: tasks.map(t => ({ to: t.to, text: share(t) !== (old ? known[keyFor(old, t.to)] ?? '' : '') ? `${t.text}\n\nImages and sounds: ${ALLOW(share(t), t.to)}` : t.text })) });
  if (steps) await send('pilot', { session: result.session, on: true, steps, goal: tasks.map(t => t.text).join('\n'), media: allow === '' ? '' : ALLOW(allow) });
  if ((session || data.session) === now) { session = result.session; localStorage.setItem('last', session); }
  made.add(result.session);
  const fresh = tasks.map(t => [keyFor(result.session, t.to), share(t)]);
  localStorage.setItem('agreed', JSON.stringify(Object.fromEntries([...fresh, ...Object.entries(known).filter(([k]) => !fresh.some(f => f[0] === k))].slice(0, 200))));
  if (!old && tasks[0].to === 'manager') localStorage.setItem('allow', allow);
}
$('composer').onsubmit = e => {      // never waits for earlier work: write, send, write the next one
  e.preventDefault();
  const text = $('text').value.trim(), tasks = text && data ? split(text) : [], allow = $('allow').value, folder = place || null;
  const steps = tasks.every(t => t.to === 'manager') ? Number($('after').value) : 0;
  if (!tasks.length && steps && !isNew()) {      // Cleo carries on with what this chat was about
    const asked = data.chat.filter(m => m.who === 'ceo' && !m.to).slice(-3).map(m => m.text.split('\n\nImages and sounds: ')[0]).join('\n');
    $('after').value = '';
    send('pilot', { session: data.session, on: true, steps, goal: asked, media: allow === '' ? '' : ALLOW(allow) }).then(() => { shownError = ''; return poll(); }).catch(fail);
    return;
  }
  if (!tasks.length) return;
  play('sent');
  $('after').value = '';
  $('text').value = '';
  drawTo();
  line = line.then(() => deliver(tasks, allow, folder, steps)).then(async () => {
    shownError = '';
    await poll();
    if (tab === 'talk') $('scroll').scrollTop = $('scroll').scrollHeight; else $('d-chat').scrollTop = $('d-chat').scrollHeight;
  }).catch(err => { if (!$('text').value) $('text').value = text; fail(err); });
};
$('text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('composer').requestSubmit(); } };

// what the CEO allows for images and sounds; the line is added to the task, so it is plain to see
const agreed = () => JSON.parse(localStorage.getItem('agreed') ?? '{}');
const ALLOW = (v, id = 'manager') => id !== 'manager' ? ALLOW(v).replace('the team may', 'you may') : v === '' ? 'ask me before downloading files or using ElevenLabs credits.' : v === '0' ? 'the team may make images in Gemini and download them into this project. Do not use ElevenLabs credits.'
  : `the team may make images in Gemini and sounds in ElevenLabs, and download them into this project. Use up to ${Number(v).toLocaleString('en')} ElevenLabs credits in total.`;

// ---------- projects: pick a folder on this PC, or carry on with a chat ----------
let folders = [], place = localStorage.getItem('folder') ?? '';      // where a new chat works
const parent = path => path.split(/[\\/]/).slice(0, -1).join('\\'), nameOf = path => path ? path.split(/[\\/]/).pop() : 'Studio', same = (a, b) => a.toLowerCase() === b.toLowerCase();
const isNew = () => !data?.studio || data.session === 'new' || !data.session;
const openFolder = () => isNew() ? place : data.sessions.find(s => s.id === data.session)?.folder ?? '';
async function loadFolders() {
  try { folders = (await (await fetch('api/folders')).json()).folders ?? []; } catch { return; }
  for (const path of JSON.parse(localStorage.getItem('folders') ?? '[]')) if (!folders.some(f => same(f.path, path))) folders.push({ path, name: nameOf(path) });
  if ($('picker').hidden === false) drawPicker();
}
function goTo(id, folder) {
  session = id;
  if (folder !== undefined) { place = folder; localStorage.setItem('folder', folder); }
  if (id !== 'new') localStorage.setItem('last', id);
  shownError = '';
  if (chosen) choose(null); else { to = []; }
  openPicker(false);
  show('talk');
  poll();
  if (id === 'new') $('text').focus();
}
function openPicker(open) {
  $('picker').hidden = !open;
  $('project').setAttribute('aria-expanded', open);
  $('project').querySelector('i').textContent = open ? 'Close' : 'Switch';
  document.querySelector('aside').classList.toggle('picking', open);
  if (open) { $('find').value = ''; pickerKey = ''; more.clear(); drawPicker(); loadFolders(); $('find').focus(); }
}
const ago = at => { const m = (Date.now() / 1000 - at) / 60; return m < 2 ? 'now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const more = new Set();
let pickerKey = '';
function drawPicker() {
  if (!data) return;
  const want = $('find').value.trim().toLowerCase(), chats = data.sessions.filter(s => s.studio), all = new Map([['', { path: '', name: 'Studio', chats: [] }]]);
  for (const f of folders) all.set(f.path.toLowerCase(), { ...f, chats: [] });
  for (const c of chats) { const k = c.folder.toLowerCase(); if (!all.has(k)) all.set(k, { path: c.folder, name: nameOf(c.folder), chats: [] }); all.get(k).chats.push(c); }
  const list = [...all.values()].map((f, i) => ({ ...f, i, chats: f.chats.sort((a, b) => b.at - a.at) })).sort((a, b) => (b.chats[0]?.at ?? 0) - (a.chats[0]?.at ?? 0) || a.i - b.i);
  const shown = list.map(f => ({ ...f, chats: !want || f.name.toLowerCase().includes(want) ? f.chats : f.chats.filter(c => c.label.toLowerCase().includes(want)) })).filter(f => !want || f.name.toLowerCase().includes(want) || f.chats.length);
  const key = JSON.stringify([want, [...more], data.session, place, shown.map(f => [f.path, f.chats.map(c => [c.id, c.busy, c.asks, ago(c.at)])])]);
  if (key === pickerKey) return;
  pickerKey = key;
  const light = c => c.asks ? el('em', { className: 'ask', textContent: 'Needs you' }) : c.busy ? el('em', { className: 'on', textContent: 'Working' }) : el('span', { className: 'soft', textContent: ago(c.at) });
  $('places').replaceChildren(...shown.map(f => {
    const here = same(f.path, openFolder()), max = want || more.has(f.path) ? 40 : 3;
    return el('div', { className: 'place' + (here ? ' here' : '') },
      el('div', { className: 'head' },
        el('button', { type: 'button', className: 'open', title: f.path || 'Work that is not in one of your project folders', onclick: () => goTo(f.chats[0]?.id ?? 'new', f.path) }, el('b', { textContent: f.name }), el('small', { textContent: f.path ? parent(f.path) : 'New things, not in one of your projects' })),
        el('button', { type: 'button', className: 'btn', textContent: 'New chat', ariaLabel: `New chat in ${f.name}`, onclick: () => goTo('new', f.path) })),
      ...f.chats.slice(0, max).map(c => el('button', { type: 'button', className: 'chat' + (c.id === data.session ? ' here' : ''), onclick: () => goTo(c.id) }, el('span', { textContent: c.label }), light(c))),
      ...(f.chats.length > max ? [el('button', { type: 'button', className: 'chat soft', textContent: `Show ${f.chats.length - max} more`, onclick: () => { more.add(f.path); drawPicker(); } })] : []));
  }), ...(shown.length ? [] : [el('p', { className: 'soft', textContent: 'Nothing found. Use “Open a folder” to add a project.' })]));
  $('others').lastElementChild.replaceChildren(...data.sessions.filter(s => !s.studio && (!want || s.label.toLowerCase().includes(want))).map(c => el('button', { type: 'button', className: 'chat', onclick: () => goTo(c.id) }, el('span', { textContent: c.label }), el('span', { className: 'soft', textContent: ago(c.at) }))));
}
function drawProject() {
  const s = data.sessions.find(x => x.id === data.session), [b, small] = $('project').querySelectorAll('b, small'), other = data.sessions.filter(x => x.id !== data.session && (x.asks || x.busy)), asks = other.filter(x => x.asks).length;
  $('project').title = openFolder() ? `Working in ${openFolder()}` : 'Working in the studio’s own folder';
  b.textContent = s && !s.studio ? s.label : nameOf(openFolder());
  small.textContent = (isNew() && !(s && !s.studio) ? 'New chat' : s && !s.studio ? 'Another Claude session, view only' : s?.label ?? '') ;
  $('project').querySelector('i').dataset.n = asks ? `${asks} need you` : other.length ? `${other.length} working` : '';
  if (!$('picker').hidden) drawPicker();
}
$('project').onclick = () => openPicker($('picker').hidden);
$('find').oninput = drawPicker;
$('find').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('places').querySelector('.open')?.click(); } };
$('browse').onclick = async () => {
  try {
    const { folder } = await send('browse', {});
    if (!folder) return;
    localStorage.setItem('folders', JSON.stringify([folder, ...JSON.parse(localStorage.getItem('folders') ?? '[]').filter(f => !same(f, folder))].slice(0, 20)));
    if (!folders.some(f => same(f.path, folder))) folders.unshift({ path: folder, name: nameOf(folder) });
    goTo('new', folder);
  } catch (e) { fail(e); }
};
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPicker($('picker').hidden); } else if (e.key === 'Escape' && !$('picker').hidden) { e.stopImmediatePropagation(); openPicker(false); $('project').focus(); } });
loadFolders();

// ---------- stop ----------
let haltedAt = 0;
async function halt(button, what = {}) {      // answers at once: the button changes before the office replies
  const name = button.textContent;
  haltedAt = Date.now();
  button.disabled = true; button.textContent = 'Stopping…';
  try { await send('stop', { session: data.session, ...what }); await poll(); } catch (e) { fail(e); }
  button.disabled = false; button.textContent = name;
}
$('stop').onclick = $('halt').onclick = e => halt(e.currentTarget);
document.querySelectorAll('.idea').forEach(b => {
  const text = b.textContent.trim();
  b.onclick = () => { $('text').value = text; if (b.dataset.media && !$('allow').value) $('allow').focus(); else $('text').focus(); };
});
$('new').onclick = () => goTo('new', data ? openFolder() : place);

// ---------- faces ----------
function face(p, size) {
  const img = el('img', { className: 'face', alt: '', width: size, height: size });
  const load = () => { try { img.src = photo(p); } catch { img.remove(); } };
  requestIdleCallback ? requestIdleCallback(load, { timeout: 1500 }) : setTimeout(load, 60);
  return img;
}
function ideaFaces() {
  for (const b of document.querySelectorAll('.idea')) if (!b.querySelector('.face')) b.prepend(el('span', { className: 'faces' }, ...b.dataset.faces.split(',').map(id => data.people.find(p => p.id === id)).filter(Boolean).map(p => face(p, 32))));
}

// ---------- on the 3D view ----------
$('rooms').append(...[['', 'Whole office'], ['lead', 'Management'], ['dev', 'Development'], ['design', 'Design'], ['art', 'Art'], ['qa', 'Testing'], ['sound', 'Sound'], ['biz', 'Business'], ['lounge', 'Lounge'], ['cafe', 'Café']].map(([zone, name]) =>
  el('button', { type: 'button', textContent: name, onclick: () => { if (chosen) choose(null); look(zone); } })));
function drawStage() {
  const busy = data.people.filter(p => BUSY.has(p.state)), asks = data.requests.length, tokens = fmt(data.people.reduce((a, p) => a + p.new, 0));
  const line = asks ? `${asks} ${asks === 1 ? 'question needs' : 'questions need'} you` : data.running ? busy.length ? `${busy.length} working` : 'Working' : 'Everyone is free';
  $('hud').className = asks ? 'ask' : data.running ? 'on' : '';
  $('hud').textContent = `${line}  ·  ${tokens} tokens in this project`;
  document.title = asks ? '(!) Needs you, The Office' : data.running ? '● Working, The Office' : 'The Office';
  setBoard(data.sessions.find(s => s.id === data.session)?.label ?? 'Ready for a new task', [['working now', String(busy.length)], ['new tokens', tokens], ['jobs done', String(data.people.reduce((a, p) => a + (p.id === 'manager' ? 0 : p.runs), 0))]]);
}

// ---------- team ----------
function grade(p) {
  if (!p.actions) return ['none', '', ''];
  if (p.actions < 5) return ['none', '', 'Too early to judge'];
  return p.useful >= 90 ? ['good', '✓', `${p.useful}% useful`] : p.useful >= 75 ? ['warn', '!', `${p.useful}% useful`] : ['bad', '✕', `${p.useful}% useful`];
}
function setGrade(e, p) { const [g, icon, text] = grade(p); e.dataset.g = g; e.dataset.icon = icon; e.textContent = text; }
function drawTeam() {
  const list = data.people, sum = k => list.reduce((a, p) => a + p[k], 0), actions = sum('actions');
  $('t-new').textContent = fmt(sum('new'));
  $('t-cached').textContent = fmt(sum('cached'));
  $('t-busy').textContent = list.filter(p => BUSY.has(p.state)).length;
  $('t-useful').textContent = actions ? Math.floor(100 * (actions - sum('failed') - sum('repeated')) / actions) + '%' : '–';
  drawPodium(list);
  const most = Math.max(1, ...list.map(p => p.new));
  for (const p of list) {
    let row = $('row-' + p.id);
    if (!row) {
      let zone = $('zone-' + p.zone);
      if (!zone) { zone = el('div', { id: 'zone-' + p.zone }, el('h3', { textContent: ZONES.find(z => z[0] === p.zone)?.[1] ?? 'Team' })); $('list').append(zone); }
      row = el('button', { className: 'row', id: 'row-' + p.id, onclick: () => choose(p.id) });
      row.innerHTML = '<span class="cells"><span class="line"><span><b></b> <span class="soft"></span></span><span class="count"></span></span><span class="meter"><i></i></span><span class="line soft"><span class="doing"></span><span class="grade"></span></span></span>';
      row.prepend(face(p, 40));
      zone.append(row);
    }
    row.classList.toggle('quiet', !p.runs || !p.new && !BUSY.has(p.state));
    row.querySelector('b').textContent = p.name;
    row.classList.toggle('head', !!p.head);
    row.querySelector('.soft').textContent = (p.head ? 'Head, ' + p.role.toLowerCase().replace('qa', 'QA') : p.role) + (p.rewards?.stars ? `  ★ ${p.rewards.stars}` : '');
    row.querySelector('.count').textContent = fmt(p.new);
    row.querySelector('i').style.width = p.new / most * 100 + '%';
    row.querySelector('.doing').textContent = status(p);
    setGrade(row.querySelector('.grade'), p);
  }
  const p = list.find(x => x.id === chosen);
  $('overview').hidden = !!p;
  $('detail').hidden = !p;
  if (!p) return;
  drawPerson(p);
  if ($('d-photo').dataset.id !== p.id) { $('d-photo').dataset.id = p.id; try { $('d-photo').src = photo(p); } catch { /* no picture */ } }
  $('d-name').textContent = p.name;
  $('d-role').textContent = p.role + (p.head ? `, head of ${p.head.toLowerCase()}` : '') + (p.model ? `, running ${p.model}` : '');
  $('d-now').textContent = (p.task ? p.task + ': ' : '') + status(p);
  setGrade($('d-grade'), p);
  $('d-why').textContent = p.actions ? `${p.failed} of ${p.actions} actions failed and ${p.repeated} repeated an earlier lookup.` : '';
  const stats = [['New tokens', fmt(p.new)], ['Re-read from cache', fmt(p.cached)], ['Written by the agent', fmt(p.output)], ['Written on failed or repeated actions', fmt(p.wasted)]];
  if (p.id !== 'manager') stats.push(['Jobs', p.runs], ['Time on jobs', span(p.seconds)]);
  $('d-stats').replaceChildren(...stats.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
  $('feed').replaceChildren(...p.feed.map(e => el('li', {},
    el('time', { textContent: new Date(e.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) }),
    el('span', {}, e.text, ...(e.failed || e.repeat ? [el('em', { textContent: e.failed ? '✕ Failed' : '! Repeated' })] : [])))));
}
// ---------- one person: their screen, your chat with them, rewards ----------
const LEVELS = [[0, 'New here'], [5, 'Bronze trophy'], [15, 'Silver trophy'], [40, 'Gold trophy']];
const level = stars => LEVELS.findLastIndex(([need]) => stars >= need);
let personKey = '';
function drawPerson(p) {
  const s = p.screen, box = $('d-screen'), src = s?.key ? 'api/screen?key=' + encodeURIComponent(s.key) : '';
  box.hidden = !s?.kind;
  if (s?.kind) {
    box.dataset.kind = s.kind;
    box.querySelector('b').textContent = s.title;
    box.querySelector('span').textContent = BUSY.has(p.state) ? 'Live' : 'Last seen';
    box.classList.toggle('live', BUSY.has(p.state));
    const pic = box.querySelector('img'), pre = box.querySelector('pre');
    if (src && pic.getAttribute('src') !== src) pic.src = src;
    pic.hidden = !src; pre.hidden = !!src || !s.lines?.length;
    pre.replaceChildren(...(s.lines ?? []).map(l => el('div', { textContent: l, className: s.kind === 'edit' ? l[0] === '+' ? 'add' : 'cut' : '' })));
  }
  $('d-stop').hidden = !data.studio || !BUSY.has(p.state);
  $('d-stop').onclick = e => halt(e.currentTarget, { who: p.id });
  const talk = p.id === 'manager' ? [] : data.chat.filter(m => m.who === p.id || m.to === p.id), key = JSON.stringify([p.id, talk, p.rewards]);
  if (key === personKey) return;
  const other = JSON.parse(personKey || '[""]')[0] !== p.id;
  personKey = key;
  $('d-chat').replaceChildren(...talk.map(bubble));
  $('d-chat').scrollTop = $('d-chat').scrollHeight;
  const r = p.rewards, form = $('d-praise');
  form.hidden = !r || p.id === 'manager' || !data.studio;
  if (form.hidden) return;
  if (other) form.why.value = '';
  const at = level(r.stars), next = LEVELS[at + 1];
  $('d-stars').textContent = `★ ${r.stars} ${r.stars === 1 ? 'star' : 'stars'} from ${r.jobs} ${r.jobs === 1 ? 'job' : 'jobs'}. ` + (at ? `${LEVELS[at][1]} earned. ` : '') + (next ? `${next[1]} at ${next[0]}.` : 'Top of the studio.');
  form.querySelector('.bar i').style.width = next ? Math.min(100, 100 * (r.stars - LEVELS[at][0]) / (next[0] - LEVELS[at][0])) + '%' : '100%';
  $('d-notes').replaceChildren(...r.notes.filter(n => n.text).slice(-4).reverse().map(n => el('li', { textContent: `${n.good ? '★ ' : ''}${n.text}` })));
  const judge = async good => {
    try { await send('feedback', { session: data.session, who: p.id, good, text: form.why.value, task: p.task }); form.why.value = ''; shownError = ''; await poll(); } catch (e) { fail(e); if (!good) form.why.focus(); }
  };
  form.onsubmit = e => { e.preventDefault(); judge(true); };
  form.better.onclick = () => judge(false);
}
function drawPodium(list) {
  const top = list.filter(p => p.rewards?.stars).sort((a, b) => b.rewards.stars - a.rewards.stars).slice(0, 3), key = JSON.stringify(top.map(p => [p.id, p.rewards.stars]));
  if ($('podium').dataset.key === key) return;
  $('podium').dataset.key = key;
  $('podium').replaceChildren(...(top.length ? [el('h3', { textContent: 'Most stars' }), el('div', {}, ...top.map((p, i) => el('button', { type: 'button', className: 'place' + (i + 1), onclick: () => choose(p.id) }, face(p, 52), el('b', { textContent: p.name }), el('span', { textContent: '★ ' + p.rewards.stars }))))] : []));
}
function choose(id) {
  if (id && id !== 'manager') to = [id]; else if (chosen) to = [];
  if (data) drawTo();
  chosen = id;
  lookAt(id);
  if (id) show('team');
  if (data) drawTeam();
  if (id) $('team').scrollTop = 0;
}
onPick(choose);
$('back').onclick = () => choose(null);
addEventListener('keydown', e => { if (e.key === 'Escape' && chosen) choose(null); });

// ---------- finished work ----------
// ---------- images, sounds and 3D models, in their own tab ----------
const KINDS = { image: ['Images', 'image'], model: ['3D models', '3D model'], audio: ['Sounds', 'sound'] }, held = new Map();
let gallery = [], galleryOf = '';
const looked = () => JSON.parse(localStorage.getItem('looked') ?? '{}');
function mediaCard(m) {
  const name = m.name.split('/').pop(), title = el('figcaption', { textContent: name, title: m.name });
  if (m.kind === 'audio') return el('figure', { className: 'wide' }, title, el('audio', { src: m.url, controls: true, preload: 'metadata' }));
  const pic = el('img', { alt: '', loading: 'lazy' }), open = el('button', { type: 'button', title: m.kind === 'model' ? 'Open and turn it' : 'Open large', ariaLabel: `Open ${name}`, onclick: () => view(m) }, pic);
  if (m.kind === 'image') pic.src = m.url;
  else {
    open.dataset.note = 'Loading…';
    import('./model.js').then(t => t.picture(m.url)).then(src => { pic.src = src; open.dataset.note = '3D'; }).catch(() => { open.dataset.note = 'No preview'; });
  }
  return el('figure', {}, open, title);
}
async function drawGallery() {
  const id = data?.session, { media } = id && data.studio && id !== 'new' ? await (await fetch('api/work?session=' + encodeURIComponent(id))).json() : { media: [] };
  if (id !== data?.session) return;
  const where = openFolder().toLowerCase() || 'studio', seen = looked(), top = Math.max(0, ...media.map(m => m.at));
  if (galleryOf !== id) { galleryOf = id; held.clear(); }
  if (seen[where] === undefined || tab === 'gallery') { seen[where] = Math.max(top, seen[where] ?? 0, seen[where] === undefined ? Date.now() / 1000 : 0); }
  const fresh = m => m.at > (looked()[where] ?? Infinity);
  gallery = media.map(m => ({ ...m, url: `${m.url}&v=${m.at}`, fresh: fresh(m) }));
  $('tab-gallery').dataset.n = tab === 'gallery' ? '' : gallery.filter(m => m.fresh).length || '';
  $('g-about').textContent = gallery.length ? `Made by the team in ${nameOf(openFolder())}, newest first.` : 'What the team makes appears here. Ask for an icon, a sound or a 3D model to get started.';
  for (const [kind, [plural]] of Object.entries(KINDS)) {
    const mine = gallery.filter(m => m.kind === kind), box = $('g-' + kind).querySelector('.media');
    $('g-' + kind).hidden = !mine.length;
    $('g-' + kind).querySelector('h3').textContent = `${plural} (${mine.length})`;
    const list = mine.map(m => { if (!held.has(m.url)) held.set(m.url, mediaCard(m)); const c = held.get(m.url); if (m.fresh) c.classList.add('fresh'); return c; });
    if (list.length !== box.children.length || list.some((c, i) => box.children[i] !== c)) {      // keep the cards that stay, so a sound that plays is not cut off
      for (const c of [...box.children]) if (!list.includes(c)) c.remove();
      list.forEach((c, i) => { if (box.children[i] !== c) box.insertBefore(c, box.children[i] ?? null); });
    }
  }
  localStorage.setItem('looked', JSON.stringify(seen));
}
let shown = null, closeModel = () => {}, wanted = 0;
function view(m) {
  const mine = ++wanted;
  closeModel(); closeModel = () => {};
  shown = m;
  $('v-name').textContent = m.name;
  $('v-about').textContent = '';
  $('v-box').replaceChildren();
  if (m.kind === 'image') { const img = el('img', { src: m.url, alt: m.name, onload: () => { if (mine === wanted) $('v-about').textContent = `${img.naturalWidth} × ${img.naturalHeight} pixels`; } }); $('v-box').append(img); }
  else import('./model.js').then(t => { if (mine === wanted) closeModel = t.turn($('v-box'), m.url, text => { $('v-about').textContent = text; }); }).catch(() => { $('v-about').textContent = 'The 3D view needs an internet connection the first time.'; });
  if (!$('viewer').open) $('viewer').showModal();
}
function step(by) {
  const all = gallery.filter(m => m.kind !== 'audio').sort((a, b) => (a.kind > b.kind) - (a.kind < b.kind)), at = all.findIndex(m => m.url === shown?.url);
  if (all.length) view(all[(at + by + all.length) % all.length]);
}
$('v-back').onclick = () => step(-1);
$('v-next').onclick = () => step(1);
$('v-close').onclick = () => $('viewer').close();
$('viewer').onclick = e => { if (e.target === $('viewer')) $('viewer').close(); };
$('viewer').onclose = () => { wanted++; closeModel(); closeModel = () => {}; $('v-box').replaceChildren(); };
$('viewer').onkeydown = e => { if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); e.stopPropagation(); };

async function drawWork() {
  const { projects, folder, changed } = await (await fetch('api/work?session=' + encodeURIComponent(data?.session ?? ''))).json();
  $('changed').replaceChildren(...(folder ? [el('div', { className: 'project' }, el('h2', { textContent: folder.split(/[\\/]/).pop() }), el('p', { className: 'soft', textContent: folder }),
    el('button', { className: 'btn main', textContent: 'Open folder', onclick: () => send('open', { session: data.session }).catch(fail) }),
    changed.length ? el('ul', {}, ...changed.map(f => el('li', { textContent: f }))) : el('p', { className: 'soft', textContent: 'No files changed yet.' }))] : []));
  $('projects').replaceChildren(...(projects.length ? projects.map(p => el('div', { className: 'project' },
    el('h2', { textContent: p.name }), el('p', { className: 'soft', textContent: `${p.count} ${p.count === 1 ? 'file' : 'files'}` }),
    ...(p.play ? [el('a', { className: 'btn main', href: p.play, target: '_blank', rel: 'noopener', textContent: 'Open in browser' })] : []),
    el('ul', {}, ...p.files.map(f => el('li', {}, el('a', { href: f.url, target: '_blank', rel: 'noopener', textContent: f.name })))))) :
    folder ? [] : [el('p', { className: 'soft', textContent: 'Finished work appears here. Give the team a task to get started.' })]));
}

// ---------- accounts ----------
let filled = false;
function drawAccounts() {
  const c = data.claude;
  if (!c) return;
  $('c-status').textContent = !c.found ? 'Claude was not found on this computer. Install Claude Code, then open the office again.'
    : !c.known ? 'Checking…' : c.ok ? 'Connected' + (c.email ? ` as ${c.email}` : '') : 'Not connected. Connecting opens Claude’s own sign-in in your browser. You do this once.';
  $('c-login').hidden = !c.found || !c.known || c.ok;
  if (filled) return;
  filled = true;
  const f = $('settings');
  f.gemini.value = data.settings.gemini;
  f.elevenlabs.value = data.settings.elevenlabs;
  f.chrome.checked = data.settings.chrome;
  f.elements.mode.value = data.settings.mode;
  f.elements.speed.value = data.settings.speed;
}
$('settings').onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  try {
    await send('settings', { gemini: f.gemini.value, elevenlabs: f.elevenlabs.value, chrome: f.chrome.checked, mode: f.elements.mode.value, speed: f.elements.speed.value });
    $('saved').textContent = 'Saved. Permission changes at once. Speed changes when someone starts their next conversation.';
  } catch (err) { $('saved').textContent = err.message; }
};
$('settings').oninput = () => { $('saved').textContent = ''; };
document.querySelectorAll('.copy').forEach(b => { const name = b.textContent; b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = b.dataset.copy; } setTimeout(() => { b.textContent = name; }, 4000); }; });
document.querySelectorAll('[data-login]').forEach(b => {
  b.onclick = async () => { try { await send('login', {}); b.textContent = 'Finish in your browser…'; setTimeout(() => { b.textContent = 'Connect Claude'; }, 20000); } catch (e) { fail(e); } };
});

// ---------- tabs and updates ----------
const TABS = ['talk', 'team', 'gallery', 'work', 'accounts'];
function show(name) {
  tab = name;
  for (const t of TABS) { $(t).hidden = t !== name; $('tab-' + t).setAttribute('aria-selected', t === name); }
  if (name === 'talk') { $('tab-talk').dataset.n = ''; $('tab-talk').title = ''; }
  $('desk').hidden = name !== 'talk' && name !== 'team';
  if (name === 'work') drawWork().catch(() => {});
  if (name === 'gallery') drawGallery().catch(() => {});
}
for (const t of TABS) $('tab-' + t).onclick = () => { if (chosen && t !== 'team') choose(null); show(t); };
show('talk');

/** At most one sound per update, the most important first. */
function announce(was, finished) {
  const changed = (from, to) => data.people.some(p => to(p) && was.people.some(o => o.id === p.id && from(o)));
  if (data.requests.some(r => !was.requests.some(o => o.id === r.id))) play('ask');
  else if (data.error && data.error !== was.error || Date.now() - haltedAt > 6000 && changed(o => BUSY.has(o.state), p => p.state === 'stopped')) play('error');
  else if (finished.length) play('done');
  else if (changed(o => !BUSY.has(o.state), p => p.id !== 'manager' && BUSY.has(p.state))) play('start');
}

let asked = 0, wasRunning = null, madeAt = 0;
async function poll() {
  const mine = ++asked;
  try {
    const next = await (await fetch('api/state?session=' + encodeURIComponent(session))).json();
    if (mine !== asked) return;
    if (next.error && !next.people) throw new Error(next.error);
    if (data && data.session !== next.session && !(data.session === 'new' && next.running)) { clearPeople(); $('list').replaceChildren(); if (chosen) choose(null); }
    // compare only with the same project, so opening the page or switching projects stays quiet
    const was = data && (data.session === next.session || data.session === 'new' && made.has(next.session)) ? data : null;
    data = next;
    const finished = showPeople(data.people, status);
    if (was) announce(was, finished);
    drawTalk(); drawTeam(); drawAccounts(); drawStage(); ideaFaces();
    const which = data.session + data.running;
    if (which !== wasRunning || data.running && Date.now() - madeAt > 15000) { wasRunning = which; madeAt = Date.now(); drawGallery().catch(() => {}); if (tab === 'work') drawWork().catch(() => {}); }
    $('note').textContent = '';
  } catch (e) {
    if (mine === asked) $('note').textContent = e instanceof TypeError ? 'The office is not running. Start it again and this page will reconnect.' : `Could not read the logs. ${e.message}`;
  }
}
(async function loop() { await poll(); setTimeout(loop, 1200); })();
function drawSound() {
  $('sound').textContent = soundOn ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', soundOn);
}
drawSound();
$('sound').onclick = () => {
  soundOn = !soundOn;
  localStorage.setItem('sound', soundOn ? 'on' : 'off');
  drawSound();
  play('done');
};
