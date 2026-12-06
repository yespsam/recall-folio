import { familyText, recall } from './memory.mjs';
import * as archive from './storage.js';

const $ = id => document.getElementById(id);
const shelf = () => $('shelf').value;
const date = stamp => new Date(stamp).toLocaleDateString('zh-CN');
let records = [];
let questions = [];
let readVersion = 0;
let toastTimer;
let previewUrl;
let detailUrl;
let recording;
let draftAudio;
let recordTimer;
let draftVersion = 0;
let micPending = false;
let limitReached = false;
const maxAudioBytes = 12 * 1024 * 1024;

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, className, onClick) {
  const b = el('button', text, className);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

function toast(message) {
  clearTimeout(toastTimer);
  const node = $('toast');
  node.textContent = message;
  node.hidden = false;
  toastTimer = setTimeout(() => { node.hidden = true; }, 4000);
}

function errorText(error) {
  if (error?.name === 'QuotaExceededError') return '本机存储空间不足，未保存。';
  return '档案读写失败，请检查浏览器的本地存储权限后重试。';
}

async function refresh() {
  const version = ++readVersion;
  try {
    const rows = await archive.list(shelf());
    if (version !== readVersion) return;
    records = rows.sort((a, b) => b.created.localeCompare(a.created));
    renderArchive();
    renderThread();
  } catch (error) {
    if (version === readVersion) {
      records = [];
      renderArchive();
      renderThread();
      $('cards').textContent = errorText(error);
    }
  }
}

function renderArchive() {
  const demo = shelf() === 'demo';
  $('listTitle').textContent = demo ? '示例条目' : '我的条目';
  $('count').textContent = records.length + ' 则';
  $('intro').textContent = demo ? '这些故事均为虚构，可自由试读、提问和修订。' : '把还记得的瞬间，写成可以回访的原始记录。';
  $('switchShelf').textContent = demo ? '回到我的档案 ↗' : '试读虚构档案 ↗';
  $('chatIntro').textContent = (demo ? '当前使用虚构示例。' : '当前使用我的档案。') + '回答会引用相关原文，你可以打开出处，补充自己的说法。';
  const cards = $('cards');
  cards.replaceChildren();
  if (!records.length) {
    const empty = el('div', undefined, 'empty');
    empty.append(el('h3', '这里还没有回忆'), el('p', '从一件你还记得的小事写起。'));
    cards.append(empty);
  }
  for (const r of records) {
    const card = button('', 'card', () => showDetail(r.id));
    card.append(el('span', r.when || '时间未注明', 'card-time'), el('h3', r.title),
      el('p', r.body || '原声记录'), el('span', r.revisions.length ? r.revisions.length + ' 次修订  ↗' : '打开原件  ↗', 'card-foot'));
    cards.append(card);
  }
}

function route() {
  const chatting = location.hash === '#chat';
  $('archive').hidden = chatting;
  $('chat').hidden = !chatting;
  for (const [id, active] of [['archiveNav', !chatting], ['chatNav', chatting]]) {
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
}

function switchShelf() {
  questions = [];
  records = [];
  $('question').value = '';
  renderThread();
  renderArchive();
  refresh();
}

function renderThread() {
  const thread = $('thread');
  thread.replaceChildren();
  for (const question of [...questions].reverse()) {
    const panel = el('article', undefined, 'answer');
    panel.append(el('h3', question));
    const answer = recall(question, records);
    if (answer) {
      const record = records.find(r => r.id === answer.id);
      panel.append(el('span', '与问题相关的' + answer.kind, 'meta'), el('blockquote', answer.text, 'quotation'),
        button('查看出处 · ' + record.title + ' ↗', 'source', () => showDetail(record.id, question)));
    } else {
      panel.append(el('p', '这部分你还没告诉我，或现有文字里没有找到对应表述。'),
        button('查看档案并补充', 'source', () => { location.hash = 'archive'; }));
    }
    thread.append(panel);
  }
}

function releaseDetailAudio() {
  if (detailUrl) URL.revokeObjectURL(detailUrl);
  detailUrl = undefined;
}

function showDetail(id, question = '') {
  const selectedShelf = shelf();
  const r = records.find(record => record.id === id);
  if (!r) return;
  releaseDetailAudio();
  const content = $('detailBody');
  content.replaceChildren(el('h2', r.title), el('p', (r.when || '时间未注明') + '  /  记录于 ' + date(r.created), 'meta'));
  const original = el('section', undefined, 'detail-section');
  original.append(el('h3', '讲述原文'), el('p', r.body || '本条仅有录音。'));
  if (r.audio) {
    detailUrl = URL.createObjectURL(r.audio);
    const player = el('audio');
    player.controls = true;
    player.src = detailUrl;
    original.append(player);
  }
  content.append(original);
  if (r.revisions.length) {
    const revisions = el('section', undefined, 'detail-section');
    revisions.append(el('h3', '本人修订'));
    for (const rev of r.revisions) {
      revisions.append(el('p', date(rev.at) + (rev.question ? ' · ' + rev.question : ''), 'meta'), el('p', rev.text, 'quotation'));
    }
    content.append(revisions);
  }
  const form = el('form', undefined, 'detail-section');
  const prompt = el('input');
  prompt.maxLength = 300;
  prompt.value = question;
  const text = el('textarea');
  text.required = true;
  text.maxLength = 20000;
  text.rows = 3;
  const label = el('label', '对应的问题（选填）');
  const note = el('label', '我的补充或纠正');
  label.append(prompt);
  note.append(text);
  const submit = el('button', '保存修订', 'primary');
  form.append(label, note, submit);
  form.onsubmit = async event => {
    event.preventDefault();
    if (!text.value.trim()) return text.focus();
    submit.disabled = true;
    try {
      const revision = { at: new Date().toISOString(), question: prompt.value.trim(), text: text.value.trim() };
      await archive.change(selectedShelf, id, record => record.revisions.push(revision));
      await refresh();
      showDetail(id, question);
      toast('修订已保存');
    } catch (error) { toast(errorText(error)); }
    finally { submit.disabled = false; }
  };
  const controls = el('div', undefined, 'detail-section dialog-actions');
  const share = el('input');
  share.type = 'checkbox';
  share.checked = r.share;
  share.onchange = async () => {
    const checked = share.checked;
    share.disabled = true;
    try {
      await archive.change(selectedShelf, id, record => { record.share = checked; });
      await refresh();
    } catch (error) { share.checked = !checked; toast(errorText(error)); }
    finally { share.disabled = false; }
  };
  const shareLabel = el('label', undefined, 'check');
  shareLabel.append(share, ' 允许导出给家人');
  controls.append(shareLabel, button('删除这条回忆', 'plain danger', async () => {
    if (!window.confirm('删除《' + r.title + '》及其录音和全部修订？此操作无法撤销。')) return;
    try {
      await archive.remove(selectedShelf, id);
      $('detail').close();
      await refresh();
      toast('回忆已删除');
    } catch (error) { toast(errorText(error)); }
  }));
  content.append(form, controls);
  if (!$('detail').open) $('detail').showModal();
}

function resetRecording() {
  draftVersion++;
  clearTimeout(recordTimer);
  if (recording?.state === 'recording') recording.stop();
  recording = undefined;
  micPending = false;
  draftAudio = undefined;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  $('previewAudio').removeAttribute('src');
  $('previewAudio').hidden = true;
  $('recordState').textContent = '';
  $('record').textContent = '录一段原声';
  $('record').disabled = false;
  $('save').disabled = false;
}

async function toggleRecord() {
  if (recording?.state === 'recording') {
    recording.stop();
    return;
  }
  if (micPending) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    $('recordState').textContent = '当前浏览器不支持录音，可以输入文字。';
    return;
  }
  const version = draftVersion;
  let stream;
  micPending = true;
  $('save').disabled = true;
  $('recordState').textContent = '等待麦克风权限…';
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (version !== draftVersion) { stream.getTracks().forEach(track => track.stop()); return; }
    const recorder = new MediaRecorder(stream);
    recording = recorder;
    const chunks = [];
    let bytes = 0;
    let failed = false;
    limitReached = false;
    recorder.ondataavailable = event => {
      bytes += event.data.size;
      if (bytes <= maxAudioBytes) chunks.push(event.data);
      else if (recorder.state === 'recording') recorder.stop();
    };
    recorder.onerror = () => {
      failed = true;
      stream.getTracks().forEach(track => track.stop());
    };
    recorder.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      if (version !== draftVersion) return;
      clearTimeout(recordTimer);
      recording = undefined;
      $('save').disabled = false;
      $('record').textContent = '重新录音';
      if (failed || bytes > maxAudioBytes || !bytes) {
        $('recordState').textContent = '本次录音未保存，请重试。';
        return;
      }
      draftAudio = new Blob(chunks, { type: recorder.mimeType });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(draftAudio);
      $('previewAudio').src = previewUrl;
      $('previewAudio').hidden = false;
      $('recordState').textContent = limitReached ? '已录满两分钟，可试听。' : '录音已就绪，可试听。';
    };
    recorder.start(500);
    $('record').textContent = '停止录音';
    $('recordState').textContent = '正在录音，最长两分钟…';
    recordTimer = setTimeout(() => {
      limitReached = true;
      if (recorder.state === 'recording') recorder.stop();
    }, 120000);
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    if (version === draftVersion) {
      $('recordState').textContent = '未能使用麦克风，可以输入文字或检查麦克风权限。';
      $('save').disabled = false;
    }
  } finally { if (version === draftVersion) micPending = false; }
}

$('newMemory').onclick = () => {
  $('editForm').reset();
  resetRecording();
  $('editor').showModal();
  $('title').focus();
};
$('editor').onclose = resetRecording;
$('detail').onclose = () => {
  $('detailBody').replaceChildren();
  releaseDetailAudio();
};
for (const close of document.querySelectorAll('.close')) close.onclick = () => close.closest('dialog').close();
$('record').onclick = toggleRecord;
$('editForm').onsubmit = async event => {
  event.preventDefault();
  if (recording || micPending || $('save').disabled) return;
  if (!$('title').value.trim()) return $('title').focus();
  const body = $('body').value.trim();
  if (!body && !draftAudio) {
    $('recordState').textContent = '请写下讲述或录一段原声。';
    return $('body').focus();
  }
  $('save').disabled = true;
  try {
    await archive.add(shelf(), { id: crypto.randomUUID(), title: $('title').value.trim(), when: $('when').value.trim(),
      body, audio: draftAudio, share: $('share').checked, revisions: [], created: new Date().toISOString() });
    $('editor').close();
    await refresh();
    toast('已存入档案');
  } catch (error) { $('recordState').textContent = errorText(error); }
  finally { $('save').disabled = false; }
};
$('askForm').onsubmit = event => {
  event.preventDefault();
  const question = $('question').value.trim();
  if (!question) return;
  questions.push(question);
  $('question').value = '';
  renderThread();
};
$('export').onclick = async () => {
  try {
    const selectedShelf = shelf();
    const text = familyText(await archive.list(selectedShelf));
    if (!text) return toast('先打开一条回忆，勾选“允许导出给家人”。');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' }));
    const link = el('a');
    link.href = url;
    link.download = (selectedShelf === 'demo' ? '虚构示例' : '留声札') + '-家人摘录.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (error) { toast(errorText(error)); }
};
$('shelf').onchange = switchShelf;
$('switchShelf').onclick = () => {
  $('shelf').value = shelf() === 'demo' ? 'personal' : 'demo';
  switchShelf();
};
window.addEventListener('hashchange', route);
window.addEventListener('focus', refresh);
route();
refresh();
