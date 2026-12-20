// Composer: write a story, set its Medium preview and topics, and send it to Medium.
const $ = (s) => document.querySelector(s);
const editor = $('#editor');
const STORE = 'composer-draft-v1';
const STEPS = ['sent', 'opened', 'pasted', 'ready'];
const MAX_TOPICS = 5;
let topics = [];
let connected = false;
let watchdog;

/* ---------- Publishing link ---------- */
const send = (msg) => window.postMessage({ source: 'cmp-page', ...msg }, location.origin);

window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== 'cmp-host') return;
  if (e.data.type === 'ready') connected = true;
  if (e.data.type === 'progress') showProgress(e.data);
});

/* ---------- Draft: load, autosave ---------- */
function load() {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (saved) return fill(saved);
  const sample = $('#sample').content.cloneNode(true);
  const meta = sample.querySelector('[data-title]');
  meta.remove();
  const holder = document.createElement('div');
  holder.append(sample);
  fill({
    title: meta.dataset.title,
    previewTitle: meta.dataset.previewTitle,
    previewSubtitle: meta.dataset.previewSubtitle,
    topics: meta.dataset.topics.split(','),
    body: holder.innerHTML.trim(),
  });
}

function fill(d) {
  $('#title').value = d.title || '';
  $('#previewTitle').value = d.previewTitle || '';
  $('#previewSubtitle').value = d.previewSubtitle || '';
  editor.innerHTML = d.body || '';
  topics = (d.topics || []).slice(0, MAX_TOPICS);
  renderTopics();
  refresh();
}

const draft = () => ({
  title: $('#title').value.trim(),
  body: editor.innerHTML.trim(),
  previewTitle: $('#previewTitle').value.trim(),
  previewSubtitle: $('#previewSubtitle').value.trim(),
  topics,
});

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(draft()));
    $('#saved').textContent = 'Saved in this browser';
  } catch {
    $('#saved').textContent = 'Too large to autosave: images stay until you reload';
  }
  refresh();
}

/* ---------- Live UI: counters, stats, preview ---------- */
function refresh() {
  const words = editor.innerText.trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / 265));
  $('#stats').textContent = `${words.toLocaleString()} words · ${minutes} min read`;
  $('#readTime').textContent = `${minutes} min read`;
  counter('#previewTitle', '#ptCount', 100);
  counter('#previewSubtitle', '#psCount', 140);
  const firstPara = [...editor.querySelectorAll('p')].map((p) => p.innerText.trim()).find(Boolean) || '';
  $('#pvTitle').textContent = $('#previewTitle').value.trim() || $('#title').value.trim() || 'Your title';
  $('#pvSub').textContent = $('#previewSubtitle').value.trim() || firstPara.slice(0, 140) || 'Your subtitle';
  const firstImg = editor.querySelector('img');
  $('#pvImg').hidden = !firstImg;
  if (firstImg && $('#pvImg').src !== firstImg.src) $('#pvImg').src = firstImg.src;
  const title = $('#title');
  title.style.height = 'auto';
  title.style.height = `${title.scrollHeight}px`;
}

function counter(input, label, max) {
  const n = $(input).value.length;
  $(label).textContent = `${n}/${max}`;
  $(label).classList.toggle('full', n >= max);
}

/* ---------- Toolbar ---------- */
document.execCommand('defaultParagraphSeparator', false, 'p');
$('#toolbar').addEventListener('mousedown', (e) => e.preventDefault()); // keep the text selection
$('#toolbar').addEventListener('click', (e) => {
  const cmd = e.target.closest('button')?.dataset.cmd;
  if (!cmd) return;
  const block = { h2: 'h2', h3: 'h3', quote: 'blockquote' }[cmd];
  if (block) {
    const current = document.queryCommandValue('formatBlock').toLowerCase();
    document.execCommand('formatBlock', false, current === block ? 'p' : block);
  } else if (cmd === 'link') {
    const url = prompt('Link URL', 'https://');
    if (url && /^https?:\/\/\S+$/.test(url)) document.execCommand('createLink', false, url);
  } else if (cmd === 'image') {
    const sel = getSelection();
    imageRange = sel.rangeCount && editor.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    return $('#imageFile').click();
  } else {
    document.execCommand(cmd);
  }
  save();
});

/* ---------- Images: resized and embedded as data URLs, so they travel with the story ---------- */
const MAX_IMAGE_WIDTH = 1600;
let imageRange = null;

async function toDataUrl(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_WIDTH / bitmap.width);
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(bitmap.width * scale),
    height: Math.round(bitmap.height * scale),
  });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
}

async function insertImages(files, range) {
  const images = files.filter((f) => f.type.startsWith('image/'));
  const urls = (await Promise.all(images.map((f) => toDataUrl(f).catch(() => null)))).filter(Boolean);
  if (urls.length < images.length) toast('Some images could not be read.');
  if (!urls.length) return;
  editor.focus();
  const sel = getSelection();
  if (!range && !editor.contains(sel.anchorNode)) { // no caret in the story: add at the end
    range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  if (range) { sel.removeAllRanges(); sel.addRange(range); }
  document.execCommand('insertHTML', false, urls.map((u) => `<img src="${u}" alt="">`).join(''));
  save();
}

$('#imageFile').addEventListener('change', (e) => {
  insertImages([...e.target.files], imageRange);
  e.target.value = '';
});
editor.addEventListener('paste', (e) => {
  const files = [...e.clipboardData.files];
  if (!files.some((f) => f.type.startsWith('image/'))) return;
  e.preventDefault();
  insertImages(files);
});
editor.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  insertImages(files, document.caretRangeFromPoint?.(e.clientX, e.clientY));
});
// A file dropped anywhere else must not make the browser leave the page.
['dragover', 'drop'].forEach((t) => window.addEventListener(t, (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
}));

/* ---------- Topics ---------- */
function renderTopics() {
  const box = $('#chips');
  const input = $('#topicInput');
  box.querySelectorAll('.chip').forEach((c) => c.remove());
  topics.forEach((t, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = t;
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', `Remove ${t}`);
    x.onclick = () => { topics.splice(i, 1); renderTopics(); save(); };
    chip.append(x);
    box.insertBefore(chip, input);
  });
  input.disabled = topics.length >= MAX_TOPICS;
  input.placeholder = input.disabled ? 'Five topics added' : 'Add a topic…';
}

function addTopic(raw) {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return;
  if (topics.some((x) => x.toLowerCase() === t.toLowerCase())) return toast('That topic is already added.');
  topics.push(t);
  renderTopics();
  save();
}

$('#chips').addEventListener('click', () => $('#topicInput').focus());
$('#topicInput').addEventListener('keydown', (e) => {
  const input = e.target;
  if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTopic(input.value); input.value = ''; }
  if (e.key === 'Backspace' && !input.value && topics.length) { topics.pop(); renderTopics(); save(); }
});

/* ---------- Publish ---------- */
document.querySelectorAll('.js-publish').forEach((b) => b.addEventListener('click', publish));

async function publish() {
  const job = draft();
  if (!job.title || !editor.innerText.trim()) return toast('Add a title and some content first.');
  if (!connected) return toast('Publishing is not available right now. Reload the page and try again.');
  setBusy(true);
  showSteps('sent');
  $('#result').hidden = true;
  $('#steps').scrollIntoView({ behavior: 'smooth', block: 'center' });
  job.body = await embedImages(editor.innerHTML.trim());
  arm(8000, 'Publishing did not start. Reload the page and try again.');
  send({ type: 'create', job });
}

// Medium only takes images as files, so images linked from the web are downloaded and embedded.
// A site that does not allow downloads from other pages blocks this: that image is left out.
async function embedImages(html) {
  const box = document.createElement('div');
  box.innerHTML = html;
  const linked = [...box.querySelectorAll('img')].filter((img) => !img.getAttribute('src')?.startsWith('data:'));
  let failed = 0;
  await Promise.all(linked.map(async (img) => {
    try {
      const res = await fetch(img.src);
      if (!res.ok) throw new Error(res.status);
      img.src = await toDataUrl(await res.blob());
    } catch {
      img.remove();
      failed++;
    }
  }));
  if (failed) toast(`${failed} image${failed > 1 ? 's' : ''} could not be downloaded and will be left out. Add ${failed > 1 ? 'them' : 'it'} with the Image button.`);
  return box.innerHTML.trim();
}

function showProgress({ step, ok, text, url }) {
  if (step === 'error' || ok === false) return finish(false, text);
  if (step === 'ready') return finish(true, text, url);
  if (STEPS.includes(step)) showSteps(STEPS[STEPS.indexOf(step) + 1]); // other steps only show it is still working
  arm(60000, 'No progress from Medium for a minute. Check that you are signed in to Medium.');
}

// Marks every step before `active` as done and `active` as running.
function showSteps(active) {
  const at = STEPS.indexOf(active);
  document.querySelectorAll('#steps li').forEach((li, i) => {
    li.dataset.state = i < at ? 'done' : i === at ? 'active' : '';
  });
}

function finish(ok, text, url) {
  clearTimeout(watchdog);
  setBusy(false);
  const items = [...document.querySelectorAll('#steps li')];
  if (ok) items.forEach((li) => { li.dataset.state = 'done'; });
  else (items.find((li) => li.dataset.state === 'active') || items[0]).dataset.state = 'error';
  const box = $('#result');
  box.hidden = false;
  box.className = ok ? 'result' : 'result error';
  box.textContent = ok ? `${text} ` : `Something went wrong: ${text}`;
  if (ok && /^https:\/\/medium\.com\//.test(url || '')) {
    const a = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: 'Open on Medium →' });
    box.append(a);
  }
}

function arm(ms, message) {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => finish(false, message), ms);
}

function setBusy(busy) {
  document.querySelectorAll('.js-publish').forEach((b) => {
    b.disabled = busy;
    b.classList.toggle('busy', busy);
    b.lastChild.textContent = busy ? 'Publishing…' : 'Publish to Medium';
  });
}

function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Start ---------- */
['#title', '#previewTitle', '#previewSubtitle'].forEach((s) => $(s).addEventListener('input', save));
editor.addEventListener('input', save);
$('#title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(); } });
load();
send({ type: 'ping' });
